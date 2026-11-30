import { copyFile, cp, mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Arch, Platform, build as buildInstaller } from 'electron-builder';
import { build as bundle } from 'esbuild';

if (process.platform !== 'win32' || process.arch !== 'x64') {
  throw new Error('Run the Windows release build with x64 Node.js on Windows.');
}

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = async (relative) => JSON.parse(await readFile(path.join(root, relative), 'utf8'));
const { name, version, description } = await readJson('package.json');
const productName = 'DCS Kneeboard';
const buildRoot = path.join(root, 'build');
const mapNames = ['caucasus-protomaps.pmtiles', 'sinai-protomaps.pmtiles'];
const electronDist = path.join(root, 'node_modules', 'electron', 'dist');
const electronVersion = (await readFile(path.join(electronDist, 'version'), 'utf8')).trim().replace(/^v/, '');

await mkdir(buildRoot, { recursive: true });
const resolvedBuildRoot = await realpath(buildRoot);
if (resolvedBuildRoot !== path.join(await realpath(root), 'build')) {
  throw new Error('The build directory must be inside the source tree.');
}
const stage = await mkdtemp(path.join(resolvedBuildRoot, 'windows-app-'));

async function stageFile(relative, source = relative) {
  const target = path.join(stage, relative);
  await mkdir(path.dirname(target), { recursive: true });
  await copyFile(path.join(root, source), target);
}

async function stageNotices() {
  const { packages } = await readJson('package-lock.json');
  const notices = [];
  for (const [directory, dependency] of Object.entries(packages)) {
    if (!directory.startsWith('node_modules/') || dependency.dev || dependency.link) continue;
    const files = await readdir(path.join(root, directory)).catch((error) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    for (const filename of files.filter((entry) => /^(licen[cs]e|notice|copying)(?:\..+)?$/i.test(entry))) {
      const contents = await readFile(path.join(root, directory, filename), 'utf8');
      notices.push(`${directory} (${dependency.version}) / ${filename}\n\n${contents.trim()}`);
    }
  }
  await writeFile(path.join(stage, 'THIRD-PARTY-NOTICES.txt'), notices.join('\n\n---\n\n') + '\n');
}

try {
  for (const relative of ['packages/desktop/dist', 'packages/web/dist', 'dcs-scripts']) {
    await cp(path.join(root, relative), path.join(stage, relative), { recursive: true });
  }
  for (const relative of ['README.md', 'scripts/install-dcs-scripts.ps1', 'scripts/import-dcs-assets.ps1',
    'data/library/checklists/f16c-block50.json']) {
    await stageFile(relative);
  }
  for (const filename of mapNames) {
    await stageFile(`data/maps/${filename}`, `build/release-maps/${filename}`);
  }
  await stageNotices();

  const defaults = await readJson('data/config.example.json');
  defaults.maps.offlinePackOnly = true;
  await writeFile(path.join(stage, 'data/config.example.json'), JSON.stringify(defaults, null, 2) + '\n');
  await writeFile(path.join(stage, 'package.json'), JSON.stringify({
    name, version, description, productName, author: 'MMKK1209',
    main: 'packages/desktop/dist/main.js'
  }, null, 2) + '\n');

  await bundle({
    entryPoints: [path.join(root, 'packages/server/dist/index.js')],
    outfile: path.join(stage, 'packages/server/dist/index.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    legalComments: 'eof',
    banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" }
  });

  await buildInstaller({
    projectDir: stage,
    targets: Platform.WINDOWS.createTarget(['nsis'], Arch.x64),
    publish: 'never',
    config: {
      appId: 'com.mmkk1209.dcs-kneeboard',
      productName,
      electronDist,
      electronVersion,
      // Keep files that Windows PowerShell and HTTP Range need on the filesystem.
      asar: false,
      npmRebuild: false,
      files: ['**/*'],
      directories: { output: path.join(buildRoot, 'windows') },
      win: { signAndEditExecutable: false },
      nsis: {
        artifactName: 'DCS-Kneeboard-Setup-${version}-win-x64.${ext}',
        perMachine: false,
        differentialPackage: false
      }
    }
  });
} finally {
  if (await realpath(stage) === stage && path.dirname(stage) === resolvedBuildRoot) {
    await rm(stage, { recursive: true, force: true });
  }
}
