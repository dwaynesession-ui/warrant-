/* Warrant — Markdown engine for Notes
 * A small, safe renderer (all text is escaped; only whitelisted tags are produced) plus editor helpers:
 * formatting, smart list continuation, indentation, interactive task toggling, wiki links.
 *
 * Supported: # headings, **bold**, *italic*, ~~strike~~, ==highlight==, `code`, ```fenced code```,
 * > quotes, - bullets, 1. numbers, - [ ] tasks (nested by indent), tables, ---, [links](url),
 * bare URLs, and [[Wiki links]] / [[Title|alias]] between notes.
 */
(function (root) {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const slugify = (s) => String(s).toLowerCase().replace(/<[^>]+>/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'section';

  const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(?:\[([ xX])\](?:\s+|$))?(.*)$/;
  const FENCE_RE = /^\s*(```|~~~)\s*([\w+#.-]*)\s*$/;
  const HEAD_RE = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
  const HR_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;
  const QUOTE_RE = /^\s*>/;
  const TABLE_SEP_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
  const WIKI_RE = /\[\[([^\]\n|]+)(?:\|([^\]\n]+))?\]\]/g;

  function indentWidth(s) { let w = 0; for (const c of s) w += c === '\t' ? 4 : 1; return w; }

  function safeUrl(u) {
    u = String(u || '').trim();
    if (/^(https?:|mailto:|tel:)/i.test(u)) return u;
    if (/^#[\w-]*$/.test(u)) return u;
    if (/^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(u)) return 'https://' + u;
    return null;
  }

  /* ---------------------------------------------------------------- inline */
  function emphasis(s) {
    // s is already escaped
    return s
      .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^\w])__(?=\S)([\s\S]*?\S)__(?!\w)/g, '$1<strong>$2</strong>')
      .replace(/(^|[^*\w])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, '$1<em>$2</em>')
      .replace(/(^|[^\w])_(?=[^\s_])([^_\n]*?[^\s_])_(?!\w)/g, '$1<em>$2</em>')
      .replace(/~~(?=\S)([\s\S]*?\S)~~/g, '<del>$1</del>')
      .replace(/==(?=\S)([^=\n]*?\S)==/g, '<mark>$1</mark>');
  }

  function inline(text, ctx) {
    ctx = ctx || {};
    const slots = [];
    const keep = (html) => '\u0000' + (slots.push(html) - 1) + '\u0000';
    let s = String(text == null ? '' : text);
    s = s.replace(/`([^`\n]+)`/g, (_, c) => keep(`<code>${esc(c)}</code>`));
    s = s.replace(WIKI_RE, (_, t, alias) => {
      const title = t.trim();
      const exists = ctx.noteExists ? ctx.noteExists(title) : true;
      return keep(`<a href="#" class="wikilink${exists ? '' : ' missing'}" data-action="wikilink" data-title="${esc(title)}" title="${exists ? 'Open note' : 'Create this note'}">${esc((alias || title).trim())}</a>`);
    });
    s = s.replace(/\[([^\]\n]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (m, t, u) => {
      const url = safeUrl(u);
      return url ? keep(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${emphasis(esc(t))}</a>`) : m;
    });
    s = s.replace(/\bhttps?:\/\/[^\s<>()\u0000]+[^\s<>().,;:!?'"\u0000]/g, (u) => keep(`<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u.replace(/^https?:\/\//, ''))}</a>`));
    s = emphasis(esc(s));
    for (let n = 0; n < 3 && s.includes('\u0000'); n++) s = s.replace(/\u0000(\d+)\u0000/g, (_, k) => slots[+k]);
    return s;
  }

  /* ---------------------------------------------------------------- blocks */
  function isBlockStart(line, next) {
    return FENCE_RE.test(line) || HEAD_RE.test(line) || HR_RE.test(line) || QUOTE_RE.test(line) || LIST_RE.test(line) ||
      (line.includes('|') && next != null && TABLE_SEP_RE.test(next));
  }

  function splitRow(row) {
    let r = row.trim();
    if (r.startsWith('|')) r = r.slice(1);
    if (r.endsWith('|') && !r.endsWith('\\|')) r = r.slice(0, -1);
    return r.split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
  }

  function renderList(items, k, ctx) {
    const base = items[k].indent;
    const ordered = items[k].ordered;
    const start = ordered ? parseInt(items[k].marker, 10) : 1;
    let html = '', hasTask = false;
    while (k < items.length && items[k].indent >= base) {
      if (items[k].indent === base && items[k].ordered !== ordered) break; // list type changes → new list
      const it = items[k++];
      let child = '';
      while (k < items.length && items[k].indent > base) { const r = renderList(items, k, ctx); child += r.html; k = r.k; }
      const body = it.extra.length ? inline(it.text, ctx) + '<br>' + it.extra.map(x => inline(x, ctx)).join('<br>') : inline(it.text, ctx);
      if (it.task) {
        hasTask = true;
        html += `<li class="task${it.checked ? ' done' : ''}"><label class="task-box"><input type="checkbox" data-action="md-task" data-line="${it.line}"${it.checked ? ' checked' : ''}${ctx.readonly ? ' disabled' : ''}><span class="tick"></span></label><div class="task-text">${body || '&nbsp;'}</div>${child}</li>`;
      } else html += `<li>${body}${child}</li>`;
    }
    const tag = ordered ? 'ol' : 'ul';
    return { html: `<${tag}${ordered && start !== 1 ? ` start="${start}"` : ''}${hasTask ? ' class="tasks"' : ''}>${html}</${tag}>`, k };
  }

  /**
   * Render markdown to HTML.
   * @returns {{html: string, headings: {lvl:number,text:string,id:string}[]}}
   */
  function render(src, ctx) {
    ctx = ctx || {};
    const offset = ctx.lineOffset || 0;
    const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [], headings = [], ids = new Map();
    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      if (/^\s*$/.test(line)) { i++; continue; }
      let m;
      if ((m = line.match(FENCE_RE))) {
        const fence = m[1], lang = m[2], buf = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith(fence)) buf.push(lines[i++]);
        i++;
        out.push(`<pre class="md-code"${lang ? ` data-lang="${esc(lang)}"` : ''}><code>${esc(buf.join('\n'))}</code></pre>`);
        continue;
      }
      if ((m = line.match(HEAD_RE))) {
        const lvl = m[1].length, text = m[2];
        let id = slugify(text); const n = ids.get(id) || 0; ids.set(id, n + 1); if (n) id += '-' + n;
        headings.push({ lvl, text: text.replace(/[*_~=`]/g, ''), id });
        out.push(`<h${lvl} id="h-${id}">${inline(text, ctx)}</h${lvl}>`);
        i++; continue;
      }
      if (HR_RE.test(line)) { out.push('<hr>'); i++; continue; }
      if (QUOTE_RE.test(line)) {
        const buf = [];
        while (i < lines.length && QUOTE_RE.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, ''));
        const inner = render(buf.join('\n'), Object.assign({}, ctx, { readonly: true }));
        out.push(`<blockquote>${inner.html}</blockquote>`);
        continue;
      }
      if (line.includes('|') && i + 1 < lines.length && TABLE_SEP_RE.test(lines[i + 1])) {
        const head = splitRow(line);
        const aligns = splitRow(lines[i + 1]).map(c => /^:-+:$/.test(c) ? 'center' : /-:$/.test(c) ? 'right' : /^:-/.test(c) ? 'left' : '');
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes('|') && !/^\s*$/.test(lines[i])) rows.push(splitRow(lines[i++]));
        const cell = (tag, c, k) => `<${tag}${aligns[k] ? ` style="text-align:${aligns[k]}"` : ''}>${inline(c, ctx)}</${tag}>`;
        out.push(`<div class="md-table"><table><thead><tr>${head.map((c, k) => cell('th', c, k)).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${head.map((_, k) => cell('td', r[k] || '', k)).join('')}</tr>`).join('')}</tbody></table></div>`);
        continue;
      }
      if (LIST_RE.test(line)) {
        const items = [];
        while (i < lines.length) {
          const L = lines[i];
          const lm = L.match(LIST_RE);
          if (lm) {
            items.push({ indent: indentWidth(lm[1]), marker: lm[2], ordered: /\d/.test(lm[2]), task: lm[3] != null, checked: /x/i.test(lm[3] || ''), text: lm[4], extra: [], line: i + offset });
            i++; continue;
          }
          if (/^\s*$/.test(L)) {
            // a blank line continues the list only if the next non-blank line is a list item
            let j = i + 1; while (j < lines.length && /^\s*$/.test(lines[j])) j++;
            if (j < lines.length && LIST_RE.test(lines[j])) { i = j; continue; }
            break;
          }
          // continuation line: indented text belongs to the previous item
          if (items.length && indentWidth(L.match(/^\s*/)[0]) > items[items.length - 1].indent) { items[items.length - 1].extra.push(L.trim()); i++; continue; }
          break;
        }
        let k = 0;
        // normalize: the shallowest indent becomes the base
        const min = Math.min(...items.map(x => x.indent));
        items.forEach(x => { x.indent -= min; });
        while (k < items.length) { const r = renderList(items, k, ctx); out.push(r.html); k = r.k; }
        continue;
      }
      // paragraph
      const buf = [line];
      i++;
      while (i < lines.length && !/^\s*$/.test(lines[i]) && !isBlockStart(lines[i], lines[i + 1])) buf.push(lines[i++]);
      out.push(`<p>${buf.map(b => inline(b.trim(), ctx)).join('<br>')}</p>`);
    }
    return { html: out.join('\n'), headings };
  }

  /* ---------------------------------------------------------------- analysis */
  function toPlain(src) {
    return String(src || '')
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(WIKI_RE, (_, t, a) => (a || t))
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/^\s*#{1,6}\s+/gm, '')
      .replace(/^\s*>\s?/gm, '')
      .replace(/^\s*([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/gm, '')
      .replace(/^\s*([-*_])(\s*\1){2,}\s*$/gm, '')
      .replace(/[*_~=`|]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function stats(src) {
    const s = String(src || '');
    const words = (toPlain(s).match(/[\w’'-]+/g) || []).length;
    let total = 0, done = 0;
    s.split('\n').forEach(l => { const m = l.match(LIST_RE); if (m && m[3] != null) { total++; if (/x/i.test(m[3])) done++; } });
    return { words, minutes: Math.max(1, Math.round(words / 230)), tasks: { total, done } };
  }

  function wikiLinks(src) {
    const out = new Set(); let m;
    const re = new RegExp(WIKI_RE.source, 'g');
    while ((m = re.exec(String(src || '')))) out.add(m[1].trim());
    return [...out];
  }

  function toggleTask(src, lineNo) {
    const lines = String(src || '').split('\n');
    const L = lines[lineNo];
    if (L == null) return src;
    lines[lineNo] = L.replace(/^(\s*(?:[-*+]|\d{1,9}[.)])\s+)\[([ xX])\]/, (_, pre, c) => `${pre}[${c === ' ' ? 'x' : ' '}]`);
    return lines.join('\n');
  }

  function renameWikiLinks(src, from, to) {
    const f = from.trim().toLowerCase();
    return String(src || '').replace(WIKI_RE, (m, t, a) => t.trim().toLowerCase() === f ? `[[${to}${a ? '|' + a : ''}]]` : m);
  }

  /* ---------------------------------------------------------------- editor helpers */
  function insertText(ta, text) {
    ta.focus();
    let ok = false;
    try { ok = document.execCommand('insertText', false, text); } catch (e) { ok = false; }
    if (!ok || ta.value.slice(ta.selectionStart - text.length, ta.selectionStart) !== text) {
      if (!ok) {
        ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      }
    }
  }

  function lineRange(v, s, e) {
    const ls = v.lastIndexOf('\n', s - 1) + 1;
    let le = v.indexOf('\n', e > s && v[e - 1] === '\n' ? e - 1 : e);
    if (le < 0) le = v.length;
    return [ls, le];
  }

  /** Wrap selection with markers (toggle off if already wrapped). */
  function wrap(ta, before, after, placeholder) {
    const v = ta.value, s = ta.selectionStart, e = ta.selectionEnd, sel = v.slice(s, e);
    if (sel && v.slice(s - before.length, s) === before && v.slice(e, e + after.length) === after) {
      ta.setSelectionRange(s - before.length, e + after.length);
      insertText(ta, sel);
      ta.setSelectionRange(s - before.length, s - before.length + sel.length);
      return;
    }
    if (sel.startsWith(before) && sel.endsWith(after) && sel.length >= before.length + after.length) {
      const inner = sel.slice(before.length, sel.length - after.length);
      insertText(ta, inner);
      ta.setSelectionRange(s, s + inner.length);
      return;
    }
    const body = sel || placeholder || '';
    insertText(ta, before + body + after);
    ta.setSelectionRange(s + before.length, s + before.length + body.length);
  }

  const MARK_RE = /^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d{1,9}[.)]\s+|>\s?)?/;

  /** Toggle a line prefix on every selected line. kind: ul | ol | task | quote | h */
  function linePrefix(ta, kind) {
    const v = ta.value, s = ta.selectionStart, e = ta.selectionEnd;
    const [ls, le] = lineRange(v, s, e);
    const lines = v.slice(ls, le).split('\n');
    let next;
    if (kind === 'h') {
      next = lines.map(l => {
        const m = l.match(/^(#{1,6})\s+/);
        const lvl = m ? m[1].length : 0;
        const body = l.replace(/^#{1,6}\s+/, '');
        const nl = lvl === 0 ? 1 : lvl >= 3 ? 0 : lvl + 1;
        return nl ? '#'.repeat(nl) + ' ' + body : body;
      });
    } else {
      const test = { ul: /^\s*[-*+]\s+(?!\[[ xX]\])/, ol: /^\s*\d{1,9}[.)]\s+/, task: /^\s*[-*+]\s+\[[ xX]\]/, quote: /^\s*>/ }[kind];
      const nonEmpty = lines.filter(l => l.trim());
      const all = nonEmpty.length > 0 && nonEmpty.every(l => test.test(l));
      let n = 0;
      next = lines.map(l => {
        if (!l.trim() && lines.length > 1) return l;
        const m = l.match(MARK_RE); const indent = m[1]; const body = l.slice(m[0].length);
        if (all) return indent + body;
        n++;
        const p = { ul: '- ', ol: `${n}. `, task: '- [ ] ', quote: '> ' }[kind];
        return indent + p + body;
      });
    }
    const out = next.join('\n');
    ta.setSelectionRange(ls, le);
    insertText(ta, out);
    if (lines.length === 1) ta.setSelectionRange(ls + out.length, ls + out.length);
    else ta.setSelectionRange(ls, ls + out.length);
  }

  /** Continue lists / quotes on Enter. Returns true if handled. */
  function smartEnter(ta) {
    const v = ta.value, s = ta.selectionStart, e = ta.selectionEnd;
    if (s !== e) return false;
    const ls = v.lastIndexOf('\n', s - 1) + 1;
    let le = v.indexOf('\n', s); if (le < 0) le = v.length;
    const line = v.slice(ls, le);
    const m = line.match(/^(\s*)(?:([-*+])\s+(\[[ xX]\]\s+)?|(\d{1,9})([.)])\s+|(>)\s?)/);
    if (!m || s < ls + m[0].length) return false;
    const content = line.slice(m[0].length);
    if (!content.trim() && s === le) {
      // empty item: end the list (or outdent one level if nested)
      if (m[1].length >= 2) { ta.setSelectionRange(ls, ls + 2); insertText(ta, ''); ta.setSelectionRange(s - 2, s - 2); }
      else { ta.setSelectionRange(ls, le); insertText(ta, ''); ta.setSelectionRange(ls, ls); }
      return true;
    }
    let marker;
    if (m[2]) marker = m[1] + m[2] + ' ' + (m[3] ? '[ ] ' : '');
    else if (m[4]) marker = m[1] + (parseInt(m[4], 10) + 1) + m[5] + ' ';
    else marker = m[1] + '> ';
    insertText(ta, '\n' + marker);
    return true;
  }

  /** Would smartEnter act at the current caret? (used for Android keyboards that skip keydown) */
  function canSmartEnter(ta) {
    const v = ta.value, s = ta.selectionStart;
    if (s !== ta.selectionEnd) return false;
    const ls = v.lastIndexOf('\n', s - 1) + 1;
    let le = v.indexOf('\n', s); if (le < 0) le = v.length;
    const m = v.slice(ls, le).match(/^(\s*)(?:([-*+])\s+(\[[ xX]\]\s+)?|(\d{1,9})([.)])\s+|(>)\s?)/);
    return !!m && s >= ls + m[0].length;
  }

  /** Indent / outdent list lines. Returns true if handled. */
  function indent(ta, out) {
    const v = ta.value, s = ta.selectionStart, e = ta.selectionEnd;
    const [ls, le] = lineRange(v, s, e);
    const lines = v.slice(ls, le).split('\n');
    if (!lines.some(l => LIST_RE.test(l))) return false;
    const next = lines.map(l => out ? l.replace(/^( {1,2}|\t)/, '') : (l.trim() ? '  ' + l : l));
    const txt = next.join('\n');
    if (txt === lines.join('\n')) return true;
    ta.setSelectionRange(ls, le);
    insertText(ta, txt);
    const delta = txt.length - (le - ls);
    if (lines.length === 1) { const p = Math.max(ls, s + (next[0].length - lines[0].length)); ta.setSelectionRange(p, p); }
    else ta.setSelectionRange(ls, le + delta);
    return true;
  }

  root.Markdown = { render, inline, toPlain, stats, wikiLinks, toggleTask, renameWikiLinks, wrap, linePrefix, smartEnter, canSmartEnter, indent, insertText, esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Markdown;
})(typeof window !== 'undefined' ? window : globalThis);
