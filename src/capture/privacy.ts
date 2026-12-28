import { parse, serialize, type DefaultTreeAdapterTypes } from 'parse5';
import { captureError, credentialUrl, redactUrlText } from './url-privacy';
import { rewriteCssUrls } from '@/resources/rewrite';

const credential = /password|passwd|passphrase|token|secret|authorization|cookie|credential|api[_-]?key/i;
/** Parse, then redact the same form attributes that the rrweb/source adapter
 * masks. Unchanged documents retain original bytes; redacted serialization is
 * explicitly marked derived by the artifact producer. Parsing cannot execute
 * scripts or fetch referenced URLs. */
export function redactHtml(html: string): { text: string; redacted: boolean } {
  const document = parse(html); let redacted = false;
  function visit(node: DefaultTreeAdapterTypes.Node, maskText = false, choice = false): void {
    if ('tagName' in node) {
      // Inline scripts can contain page state or credentials that are unrelated
      // to the visible DOM. They are not a safe checkpoint representation.
      if (node.tagName === 'script') { node.attrs = []; node.childNodes = []; redacted = true; return; }
      const classValue = node.attrs.find(attr => attr.name === 'class')?.value ?? '';
      maskText ||= /(?:^|\s)rr-mask(?:\s|$)/.test(classValue) || node.tagName === 'textarea';
      // Without a value attribute an option's text is itself the submitted value.
      choice ||= /^(select|option|optgroup)$/.test(node.tagName);
      if (/(?:^|\s)rr-block(?:\s|$)/.test(classValue)) { node.attrs = [{ name: 'class', value: 'rr-block' }]; node.childNodes = []; redacted = true; return; }
      for (const attr of node.attrs) if (maskText && attr.name !== 'class' || attr.name === 'srcdoc' || credential.test(attr.name) || credentialUrl(attr.value) || attr.name === 'value' && /^(input|textarea|select|option)$/.test(node.tagName)) { attr.value = '[redacted]'; redacted = true; }
      if (choice) for (const attr of node.attrs) if (/^(value|label|title|aria-label|aria-valuetext)$/i.test(attr.name)) { attr.value = '[redacted]'; redacted = true; }
      if ('content' in node) visit(node.content, maskText, choice);
    }
    if (node.nodeName === '#text' && 'value' in node) { const safe = maskText || choice ? '[redacted]' : redactUrlText(node.value); redacted ||= safe !== node.value; node.value = safe; }
    if ('childNodes' in node) for (const child of node.childNodes) visit(child, maskText, choice);
  }
  visit(document); return { text: redacted ? serialize(document) : html, redacted };
}

/** Runs in the inspected page through Puppeteer. Keep this function self-contained:
 * page.evaluate serializes its body, not its imported helpers. */
export function snapshotElements(doc: Document = document) {
  const selected = Array.from(doc.querySelectorAll('a,button,input,select,[role],h1,h2')).slice(0, 80);
  return selected.flatMap((el, ref) => {
    if (el.closest('.rr-block')) return [];
    const privateContent = Boolean(el.closest('.rr-mask,select,option,optgroup') || el.querySelector('.rr-mask,.rr-block,input,textarea,select,option,optgroup'));
    const form = /^(input|textarea|select|option)$/i.test(el.localName);
    const safe = (value: string | null | undefined) => {
      if (value == null) return null;
      const trimmed = value.trim().slice(0, 180);
      return /(?:password|passwd|passphrase|token|secret|authorization|cookie|credential|api[_-]?key)(?:=|%3d)|:\/\/[^/\s@]+@/i.test(trimmed)
        ? '[redacted credential URL]' : trimmed;
    };
    const escapedId = el.id && doc.defaultView?.CSS?.escape?.(el.id);
    return [{
      ref, tag: el.tagName, role: privateContent ? null : safe(el.getAttribute('role')),
      name: privateContent ? null : safe(el.getAttribute('aria-label')),
      text: privateContent || form ? '[redacted]' : safe(el.textContent),
      selector: privateContent ? null : escapedId ? '#' + escapedId : null,
    }];
  });
}

export function responsePrivacy(bytes: Buffer, mediaType: string): { data?: Buffer; redacted: boolean; excludedReason?: string; privacyError?: ReturnType<typeof captureError> } {
  if (/^(text\/html|application\/xhtml\+xml)(?:;|$)/i.test(mediaType)) {
    const result = redactHtml(bytes.toString('utf8')); return { data: result.redacted ? Buffer.from(result.text) : bytes, redacted: result.redacted };
  }
  if (/json/i.test(mediaType)) {
    let value: unknown; try { value = JSON.parse(bytes.toString('utf8')); } catch(error) { return { redacted: true, excludedReason: 'response-json-privacy-unverifiable', privacyError: captureError(error) }; }
    let redacted = false;
    function visit(input: unknown, depth = 0): unknown {
      if (depth > 256) throw new Error('Response privacy nesting budget');
      if (typeof input === 'string') { const safe = redactUrlText(input); redacted ||= safe !== input; return safe; }
      if (Array.isArray(input)) return input.map(child => visit(child, depth + 1));
      if (input && typeof input === 'object') return Object.fromEntries(Object.entries(input).map(([key, child]) => { if (credential.test(key)) { redacted = true; return [key, '[redacted]']; } return [key, visit(child, depth + 1)]; }));
      return input;
    }
    try { value = visit(value); } catch { return { redacted: true, excludedReason: 'response-privacy-nesting-budget' }; }
    return { data: redacted ? Buffer.from(JSON.stringify(value)) : bytes, redacted };
  }
  if (/^text\/|xml|javascript|svg/i.test(mediaType)) {
    const text = bytes.toString('utf8');
    let privateUrl = credentialUrl(text);
    if (/css/i.test(mediaType)) rewriteCssUrls(text, url => { privateUrl ||= credentialUrl(url); return url; });
    if (privateUrl) return { redacted: true, excludedReason: 'credential-url-in-text-response' };
  }
  return { data: bytes, redacted: false };
}
