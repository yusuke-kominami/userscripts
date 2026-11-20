// bookmarklet.js から javascript: ブックマークレット文字列を生成する。
// Node 標準機能のみ。外部パッケージのダウンロードは一切行わない。
//
//   node build-bookmarklet.mjs
//
// 出力: bookmarklet.txt（ブックマークの URL 欄にそのまま貼り付ける文字列）

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, 'bookmarklet.js'), 'utf8');

// コメントを除去し、コード部分の連続空白を 1 つに圧縮する。
// 文字列・テンプレートリテラルの中身は一切変更しない（CSS の空白を保持するため）。
function minify(input) {
    let out = '';
    let i = 0;
    const n = input.length;
    let state = 'code';

    while (i < n) {
        const c = input[i];
        const c2 = input[i + 1];

        if (state === 'code') {
            if (c === '/' && c2 === '/') { state = 'line'; i += 2; continue; }
            if (c === '/' && c2 === '*') { state = 'block'; i += 2; continue; }
            if (c === "'") { state = 'sq'; out += c; i++; continue; }
            if (c === '"') { state = 'dq'; out += c; i++; continue; }
            if (c === '`') { state = 'tpl'; out += c; i++; continue; }
            if (/\s/.test(c)) {
                let j = i;
                while (j < n && /\s/.test(input[j])) j++;
                out += ' ';
                i = j;
                continue;
            }
            out += c; i++; continue;
        }

        if (state === 'line') { if (c === '\n') state = 'code'; i++; continue; }
        if (state === 'block') {
            if (c === '*' && c2 === '/') { state = 'code'; i += 2; } else { i++; }
            continue;
        }
        // 文字列・テンプレートリテラル: そのまま出力。エスケープは次の 1 文字も透過。
        out += c;
        if (c === '\\') { out += input[i + 1] ?? ''; i += 2; continue; }
        if (state === 'sq' && c === "'") state = 'code';
        else if (state === 'dq' && c === '"') state = 'code';
        else if (state === 'tpl' && c === '`') state = 'code';
        i++;
    }

    return out.trim();
}

const minified = minify(src);
// % や空白を含むため、ブックマークとして確実に動くよう URL エンコードする。
const bookmarklet = 'javascript:' + encodeURIComponent(minified);

writeFileSync(join(here, 'bookmarklet.txt'), bookmarklet + '\n', 'utf8');

console.log(`元サイズ: ${src.length} バイト`);
console.log(`圧縮後  : ${minified.length} バイト`);
console.log(`出力     : bookmarklet.txt (${bookmarklet.length} バイト)`);
