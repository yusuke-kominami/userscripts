# userscripts

各種 Web サービス向けの UserScript をまとめて管理するリポジトリです。

> **2026-06 追記**: 社内で Tampermonkey（Chrome 拡張）が利用不可になったため、
> **ブックマークレット方式** を主軸に移行しました。経緯と方針は後述。
> Tampermonkey 版（各ディレクトリの `script.js`）も残してありますが、拡張が使える環境向けの参考扱いです。

## 📦 スクリプト一覧

| スクリプト | 説明 | 対象サイト | ブックマークレット |
|:---|:---|:---|:---|
| [rakuro-flex-hours](rakuro-flex-hours/) | ラクローにフルフレックス向け必要労働時間を表示 | raku-ro.com | ✅ 対応済 |
| [notion-clean-page-controls](notion-clean-page-controls/) | Notion ページ上部の不要ボタン非表示・余白縮小 | notion.so | ✅ 対応済 |

## 🧭 経緯（なぜブックマークレットなのか）

- 情シスの調査により「リスクの高い拡張機能」が問題視され、Tampermonkey を含む拡張が利用不可になった
- 自作スクリプトのみの利用でも、Tampermonkey という**ツール自体が広範な権限（全サイトでのコード注入・リモートコード取得機能など）を持つ**ため、ツール単位で NG という判断
- そこで **拡張機能に依存しないブックマークレット方式** に移行。`javascript:` URL をブックマークに登録してクリックで実行する
- 安全性の説明資料は [`SECURITY.md`](SECURITY.md) を参照（外部依存ゼロの検証結果つき）

### ブックマークレット方式の特徴

- ✅ Chrome 拡張が不要。情シスの拡張規制を回避できる
- ✅ 外部通信・リモートコード取得なし（外部依存ゼロを維持）
- ⚠️ Tampermonkey の `@match` 自動実行と違い、**ページを開いたら手動でクリック**して起動する
- ⚠️ タブをリロードすると効果が切れるので、その都度クリックし直す

## 🛠 動作環境

- Google Chrome（推奨）
- 拡張機能は不要（ブックマークレット方式の場合）

## 💻 インストール方法（ブックマークレット）

1. Chrome のブックマークバーを右クリック →「ページを追加」
2. **名前**: 任意（例: `Notion整形`）
3. **URL**: 対象ディレクトリの `bookmarklet.txt` の中身をまるごと貼り付け
4. 対象サイトのページを開いた状態で、そのブックマークをクリック

---

## 🧩 新しいスクリプトをブックマークレット化する手順

他のスクリプト（例: `rakuro-flex-hours`）も同じフローでブックマークレット化できます。
**外部パッケージのダウンロードは一切行わない**方針（Node 標準機能のみで最小化）です。

### 1. `bookmarklet.js` を作る

対象ディレクトリの `script.js` をベースに `bookmarklet.js` を作成する。
ブックマークレットは複数回クリックされうるので、**二重起動を防ぐ再実行ガード**を先頭に入れるのがポイント。

```javascript
(function() {
    'use strict';

    // 既に常駐済みなら再適用だけして二重起動を防ぐ
    if (window.__xxxHandle) {
        window.__xxxHandle.sync();   // 再適用が必要な処理があれば呼ぶ
        return;
    }

    // ... script.js のロジックをそのまま ...

    // 常駐ハンドルを window に保存（再クリック時の二重起動防止に使う）
    window.__xxxHandle = { sync };
})();
```

- MutationObserver などで**常駐する**スクリプトは、上記ガードが必須（外すとクリックのたびにオブザーバーが増殖する）
- CSS を1回入れるだけの**ワンショット**スクリプトなら、ガードは省略可（何度押しても `style` の ID 重複チェックで無害）

### 2. ビルドスクリプトを置く

`notion-clean-page-controls/build-bookmarklet.mjs` をディレクトリにコピーする。
このスクリプトは **Node 標準機能のみ**で動き、外部依存はゼロ。やっていることは:

- `//` `/* */` コメントを除去
- **コード部分の連続空白だけ**を1つに圧縮（`'...'` `"..."` `` `...` `` の中身は変更しない → CSS の空白を保持）
- `%` や空白を含むため、確実に動くよう全体を `encodeURIComponent` し、`javascript:` を前置

> minify（最小化）は必須ではなく、`bookmarklet.js` をそのまま `javascript:` 化しても動く。
> ただしコメント・改行が多いと URL が無駄に長くなるため、軽い圧縮をかけている。

### 3. 生成する

```bash
cd <対象ディレクトリ>
node build-bookmarklet.mjs
```

`bookmarklet.txt` が生成される（ブックマークの URL 欄に貼る文字列）。

### 4. 動作確認（任意）

生成物が壊れていないかは、デコードして構文チェックすると安心:

```bash
node -e "const fs=require('fs');const s=fs.readFileSync('bookmarklet.txt','utf8').trim();new Function(decodeURIComponent(s.replace(/^javascript:/,'')));console.log('構文OK');"
```

### 5. 更新時

ロジックを直すときは `bookmarklet.js` を編集し、`node build-bookmarklet.mjs` で `bookmarklet.txt` を再生成する。
（`bookmarklet.txt` は生成物なので直接編集しない）

---

## 📁 ディレクトリ構成（ブックマークレット対応済みの例）

```
notion-clean-page-controls/
├── script.js              # Tampermonkey 版（拡張が使える環境向けの参考）
├── bookmarklet.js         # ブックマークレットの元ソース（編集はここ）
├── build-bookmarklet.mjs  # bookmarklet.js → bookmarklet.txt 生成（Node 標準のみ）
└── bookmarklet.txt        # 生成物。ブックマークに貼り付ける javascript: 文字列
```
