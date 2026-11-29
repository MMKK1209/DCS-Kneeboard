import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import path from 'node:path';
import type { ChecklistDocument, EfbConfig, LibraryCatalog, LibraryItem } from '@dcs-efb/shared';
import { entries, HttpError, localFile, mime, object, safeName, sendFile } from './http-files.js';

const imageExtensions = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.avif']);
type LibraryRoot = { key: string; directory: string; category: LibraryItem['category']; source: LibraryItem['source'] };

function supports(root: LibraryRoot, filename: string): boolean {
  const extension = path.extname(filename).toLowerCase();
  return root.category === 'manual' ? extension === '.pdf' : imageExtensions.has(extension);
}

function validChecklist(value: unknown): value is ChecklistDocument {
  return object(value) && typeof value.id === 'string' && safeName(value.id)
    && typeof value.title === 'string' && typeof value.aircraft === 'string' && typeof value.version === 'string'
    && Array.isArray(value.sections) && value.sections.every(section =>
      object(section) && typeof section.id === 'string' && typeof section.title === 'string'
      && Array.isArray(section.items) && section.items.every(item =>
        object(item) && typeof item.id === 'string' && typeof item.label === 'string'
        && typeof item.value === 'string' && (item.note === undefined || typeof item.note === 'string')));
}

export class LibraryService {
  constructor(private readonly dataDir: string, private readonly config: () => EfbConfig['library']) {}

  private roots(): LibraryRoot[] {
    const config = this.config();
    const roots: LibraryRoot[] = [
      { key: 'charts', directory: path.join(this.dataDir, 'library', 'charts'), category: 'chart', source: 'library' },
      { key: 'manuals', directory: path.join(this.dataDir, 'library', 'manuals'), category: 'manual', source: 'library' }
    ];
    if (!config.syncDcsKneeboard) return roots;
    const saved = path.join(process.env.USERPROFILE ?? homedir(), 'Saved Games');
    const profileFolders = config.dcsSavedGamesPath
      ? [path.resolve(config.dcsSavedGamesPath)]
      : [path.join(saved, 'DCS'), path.join(saved, 'DCS.openbeta')];
    const suffix = path.join('Kneeboard', 'F-16C_50');
    profileFolders.forEach((profile, index) => {
      const directory = profile.toLowerCase().endsWith(path.sep + suffix.toLowerCase())
        ? profile : path.join(profile, suffix);
      roots.push({ key: 'dcs' + index, directory, category: 'chart', source: 'dcs-kneeboard' });
    });
    return roots;
  }

  private async scan(root: LibraryRoot, parts: string[] = []): Promise<LibraryItem[]> {
    const items: LibraryItem[] = [];
    const directory = path.join(root.directory, ...parts);
    const files = (await entries(directory)).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of files) {
      if (!safeName(entry.name)) continue;
      const relative = [...parts, entry.name];
      if (entry.isDirectory()) {
        items.push(...await this.scan(root, relative));
      } else if (entry.isFile() && supports(root, entry.name)) {
        const file = await localFile(root.directory, path.join(directory, entry.name));
        if (file) items.push({ id: root.key + '-' + Buffer.from(relative.join('/')).toString('base64url'),
          name: entry.name, category: root.category, source: root.source, mimeType: mime(entry.name),
          sizeBytes: file.size, folder: parts.length ? parts.join('/') : undefined });
      }
    }
    return items;
  }

  private async checklists(): Promise<Map<string, ChecklistDocument>> {
    const directory = path.join(this.dataDir, 'library', 'checklists');
    const documents = new Map<string, ChecklistDocument>();
    for (const entry of (await entries(directory)).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isFile() || path.extname(entry.name).toLowerCase() !== '.json') continue;
      const file = await localFile(directory, path.join(directory, entry.name));
      if (!file) continue;
      try {
        const document: unknown = JSON.parse((await readFile(file.path, 'utf8')).replace(/^\uFEFF/, ''));
        if (validChecklist(document) && !documents.has(document.id)) documents.set(document.id, document);
      } catch (error) {
        if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
    return documents;
  }

  async catalog(): Promise<LibraryCatalog> {
    const roots = this.roots();
    const [items, checklists] = await Promise.all([Promise.all(roots.map(root => this.scan(root))), this.checklists()]);
    let kneeboardPath = roots.find((root, index) => root.source === 'dcs-kneeboard' && items[index].length)?.directory ?? null;
    if (!kneeboardPath) {
      for (const root of roots.filter(root => root.source === 'dcs-kneeboard')) {
        const info = await stat(root.directory).catch(error => {
          if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return null;
          throw error;
        });
        if (info?.isDirectory()) {
          kneeboardPath = root.directory;
          break;
        }
      }
    }
    const catalog = items.flat();
    return { charts: catalog.filter(item => item.category === 'chart'),
      manuals: catalog.filter(item => item.category === 'manual'),
      checklists: Array.from(checklists.values(), ({ id, title, aircraft, sections }) => ({
        id, title, aircraft, sectionCount: sections.length,
        itemCount: sections.reduce((total, section) => total + section.items.length, 0)
      })),
      kneeboardSyncEnabled: this.config().syncDcsKneeboard, kneeboardPath };
  }

  async serve(request: IncomingMessage, response: ServerResponse, id: string | null): Promise<void> {
    const key = id?.match(/^([a-z0-9]+)-([A-Za-z0-9_-]+)$/);
    if (!key) throw new HttpError(400, 'INVALID_LIBRARY_ID');
    const bytes = Buffer.from(key[2], 'base64url');
    if (bytes.toString('base64url') !== key[2]) throw new HttpError(400, 'INVALID_LIBRARY_ID');
    const parts = bytes.toString('utf8').split('/');
    if (!parts.every(safeName)) throw new HttpError(400, 'INVALID_PATH');
    const root = this.roots().find(candidate => candidate.key === key[1]);
    if (!root || !supports(root, parts.at(-1)!)) throw new HttpError(404, 'FILE_NOT_FOUND');
    const file = await localFile(root.directory, path.join(root.directory, ...parts));
    if (!file) throw new HttpError(404, 'FILE_NOT_FOUND');
    await sendFile(request, response, file, mime(parts.at(-1)!));
  }

  async checklist(id: string): Promise<ChecklistDocument> {
    if (!safeName(id)) throw new HttpError(400, 'INVALID_PATH');
    const document = (await this.checklists()).get(id);
    if (!document) throw new HttpError(404, 'CHECKLIST_NOT_FOUND');
    return document;
  }
}
