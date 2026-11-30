export type CopyStatus = 'copied' | 'manual';

export function selectTextElement(element: HTMLInputElement | HTMLTextAreaElement | null, textLength?: number): boolean {
  if (!element) return false;
  try {
    element.focus({ preventScroll: true });
    element.select();
    const end = textLength ?? element.value.length;
    element.setSelectionRange(0, end);
    return true;
  } catch {
    return false;
  }
}

/**
 * Copies text following W3C Clipboard API rules with graceful LAN HTTP fallback:
 * 1. In a secure context with navigator.clipboard.writeText, write directly.
 *    If rejected (e.g. clipboard permission denied/disabled), do not report success;
 *    select the visible text input for manual copying.
 * 2. In non-secure contexts (such as LAN HTTP), synchronously attempt
 *    document.execCommand('copy') while user activation is active.
 * 3. Only return 'copied' when a write actually succeeded; otherwise select the
 *    full text and return 'manual'.
 */
export async function copyTextWithFallback(
  text: string,
  targetInput?: HTMLInputElement | HTMLTextAreaElement | null
): Promise<CopyStatus> {
  if (!text) return 'manual';

  const hasAsyncClipboard =
    typeof window !== 'undefined' &&
    window.isSecureContext &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.clipboard) &&
    typeof navigator.clipboard.writeText === 'function';

  if (hasAsyncClipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return 'copied';
    } catch {
      selectTextElement(targetInput ?? null, text.length);
      return 'manual';
    }
  }

  if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
    if (targetInput) {
      const previousActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      selectTextElement(targetInput, text.length);
      try {
        if (document.execCommand('copy')) {
          targetInput.setSelectionRange(0, 0);
          targetInput.blur();
          previousActive?.focus({ preventScroll: true });
          return 'copied';
        }
      } catch {
        // Fall through to manual copy state with text selected
      }
      selectTextElement(targetInput, text.length);
      return 'manual';
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.setAttribute('aria-hidden', 'true');
    textarea.style.position = 'fixed';
    textarea.style.top = '0';
    textarea.style.left = '-9999px';
    textarea.style.width = '1px';
    textarea.style.height = '1px';
    textarea.style.opacity = '0';
    textarea.style.fontSize = '16px';
    textarea.style.userSelect = 'text';
    textarea.style.setProperty('-webkit-user-select', 'text');

    const previousActive = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.appendChild(textarea);
    try {
      selectTextElement(textarea, text.length);
      if (document.execCommand('copy')) {
        return 'copied';
      }
    } catch {
      // Fall through to manual copy state
    } finally {
      document.body.removeChild(textarea);
      previousActive?.focus({ preventScroll: true });
    }
  }

  selectTextElement(targetInput ?? null, text.length);
  return 'manual';
}
