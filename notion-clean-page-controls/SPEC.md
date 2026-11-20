# notion-clean-page-controls 仕様書

## 1. 機能概要

Notion ページ上部の不要なコントロールボタンを非表示にし、余白を縮小する UserScript。

## 2. 要件定義

### 2.1 変更内容

| 対象 | 適用前 | 適用後 |
|:---|:---|:---|
| `.layout.layout-wide` のマージン幅 | デフォルト値 | `--margin-width: 60px` |
| `.notion-page-controls` の上余白 | `padding-top: 80px` | `padding-top: 45px` |
| Add icon ボタン | 表示 | 非表示 |
| Add cover ボタン | 表示 | 非表示 |
| Add verification ボタン | 表示 | 非表示 |
| Add comment ボタン | 表示 | 非表示 |
| ページアイコン | 表示 | 非表示 |
| タイムラインのサブアイテムトグル | 閉じた状態 | 自動展開（クリックを代行） |
| 子タスク行の横ボーダー（最後の子タスクを除く） | 表示 | 非表示（子タスク同士を一体化） |
| 子タスクのタスク名 | 通常表示 | 「-」マーカー付き・控えめな文字色 |
| 親タスクと子タスクを繋ぐ線・依存線 | 通常の濃さ | 薄く表示（`opacity: 0.15`） |
| 親タスクのタイムラインバー上のプロパティ | タスク名・ステータス表示 | 非表示（期間を示す細いバーのみ） |
| 親タスクのタイムラインバーの高さ | 通常サイズ (24px) | コンパクト (14px)（期間の概要表示に特化） |

### 2.2 対象ページ

- 余白・ボタン非表示（ページクリーンアップ）は `PAGE_CLEANUP_TARGETS` に登録された複数のページ ID に適用
- タイムライン固有のカスタマイズは `TIMELINE_PAGE_ID` のページのみに適用
- URL パス内にページ ID が含まれるかで判定し、他の Notion ページには影響しない

### 2.3 対象セレクタ

- `.layout.layout-wide` — レイアウトのマージン幅を 60px に固定
- `.notion-page-controls` — コンテナの余白調整
- `.notion-page-controls > div[role="button"]` — 各ボタンの非表示
- `.notion-page-controls > [data-popup-origin]` — verification ラッパーの非表示
- `.notion-record-icon[aria-label*="page icon"]` — ページアイコンの非表示

## 3. Tampermonkey 登録用ヘッダー

```javascript
// ==UserScript==
// @name         notion-clean-page-controls
// @description  Notion ページ上部の不要ボタンを非表示にし余白を縮小
// @version      2026-06-01
// @match        *://*.notion.so/*
// @match        *://*.notion.com/*
// @require      file:///{リポジトリのパス}/notion-clean-page-controls/script.js
// @grant        none
// @run-at       document-start
// ==/UserScript==

var TARGET_PAGE_ID = '<your-page-id>';
```

## 4. 実装詳細

### 4.1 技術スタック

- **実行環境**: Tampermonkey (UserScript)
- **対象サイト**: `*://*.notion.so/*` および `*://*.notion.com/*`（Tampermonkey の `@match`）。Notion は本体ドメインを `app.notion.com` に移行したため両方を指定する
- **対象ページ**: Tampermonkey スクリプト本体で `TARGET_PAGE_ID` 変数に設定したページ ID で指定
- **言語**: JavaScript (Vanilla JS)
- **方式**: CSS インジェクション（`<style>` 要素を `<head>` に追加）

### 4.2 実装方式

`!important` 付きの CSS ルールを注入し、Notion の既存スタイルを上書きする。スタイル変更は CSS のみで軽量。サブアイテムトグルの自動展開は DOM 操作（ボタンクリック）で実現。

### 4.3 SPA 対応

Notion は SPA のため、ページ遷移時にスクリプトが再実行されない。以下の仕組みで URL 変化を検知し、CSS の注入/除去を切り替える：

- `MutationObserver`（`document.body` の子孫変更）で URL 変化を検知
- `popstate` イベントでブラウザの戻る/進むに対応
- 対象ページ以外では `<style>` 要素を除去

### 4.4 サブアイテムの自動展開

Notion のネスト表示（サブアイテムをトグルで開閉するモード）では、開閉状態がリロードで保持されず毎回手動でトグルを押す必要がある。これをスクリプトで代行する。

**対象要素**

```
[role="button"][aria-expanded]:has(.arrowCaretDownFillSmall)
```

`aria-expanded="false"` かつキャレットアイコンを持つものだけをクリックする。ページを開くリンク（`<a href="/p/...">`）は別要素のため誤爆しない。

トグルは左パネルの行（`.notion-collection-item`）とタイムラインバー（`.notion-timeline-item`）の両方にあるが、**左パネル側を優先**する。タイムラインバーは横スクロールの範囲外だと描画されておらず、クリック対象が存在しないことがあるため。

**判定はすべて左パネルの行（`.notion-collection-item`）で行う**

タイムラインバーは横スクロールの範囲外だと描画されず、判定が虫食いになるため使わない。左パネルは表示中の行すべてが必ず存在する。

タスク名セルの構造は以下のとおり。

```html
<div class="notion-table-view-cell" data-col-index="0">
  <div style="display: flex; margin-top: 6px;">
    <div style="width: 4px;"></div>          ← インデント量（親タスク = 4px）
    <div role="button" aria-expanded="false" aria-label="開く">
      <svg class="arrowCaretDownFillSmall" style="…; fill: var(--c-icoPri);">
```

| 判定 | 見る場所 |
|:---|:---|
| 階層（親／子） | トグルの直前にあるスペーサー div の `width`。最小値（± 6px）の行が親タスク |
| 子タスクの有無 | キャレット SVG の `fill`。`--c-icoPri` = あり / `--c-icoSec` = なし |

スペーサーの幅はインデント量そのものなので、`getBoundingClientRect()` で描画位置を測る必要がない。

キャレットの色はホバーやコメントの有無では変化しない（ホバー中の行・コメント付きの行がいずれも `--c-icoSec` であることを実 DOM で確認済み）。

**色が確定するまで待つ**

キャレットの色は行の描画より遅れて確定する（Notion がサブアイテムの情報を取得してから色が付く）。最初の走査で 1 件も `--c-icoPri` が見つからないからといって即座に「判別不能」と決めつけると、親タスク全件展開のフォールバックに倒れてしまう。

そのため 1 件も見つからない間は、**展開は行わず**、800ms ごとに最大 5 回まで再走査する。それでも見つからなければ判別不能とみなし、`console.warn` を出して親タスク全件を対象にする。

あわせて「親タスク確定」の記録（`confirmedParentIds`）は**色で判別できていたときの展開結果だけ**を昇格させる。フォールバック中の結果まで記録すると、一度倒れたら二度と絞り込みに戻れなくなるため。

左パネルの行を 1 つも取得できない場合は、誤展開を避けるため何もしない（`console.warn` を 1 回だけ出力）。

**トグルの表示**

トグルは親タスク・子タスクとも表示したままにする。子タスクの下に孫タスクを作ることがあり、子タスクのトグルを消すと孫タスクを開けなくなるため。自動展開の対象は親タスクだけで、孫タスクは子タスクのトグルを手で押して開く。

`.notion-timeline-item` / `.notion-collection-item` には階層を表す属性を付与している。いまは CSS から参照していない。

| 属性 | 対象 |
|:---|:---|
| `data-nested-child` | 子タスク |
| `data-no-subitems` | 子タスクを持たない親タスク（展開の対象外） |

トグルを再び隠したくなれば、これらの属性を使う CSS を 1 ブロック足すだけでよい。インデント判定はスペーサー div の `width` を読んでいるので、トグルを隠しても影響しない。

**安全策**

| 懸念 | 対策 |
|:---|:---|
| 子タスクのトグルまで開く | スペーサー div の幅で親タスクのみに限定（上記） |
| 子タスクを持たない親タスクまで開く | キャレットの `fill` で判別（上記） |
| 誤ったボタンの連打 | 1 パス分をクリックし終えた 700ms 後に `aria-expanded` をまとめて検証。5 クリックしても 1 件も展開できていなければ `console.warn` を出して以降の処理を停止 |
| クリックが効かなかった行の取りこぼし | 検証で展開を確認できた行だけを「展開済み」として記録。反応しなかった行は次のパスで再試行する（同一行は最大 3 回） |
| 画面外の行が展開されない | 1 パスの終了 800ms 後に再走査する。仮想スクロールで新たに描画された行・展開で増えた行・再試行対象がなくなった時点で自然に停止する |
| 手動で閉じたものの再展開 | 展開済みの `data-block-id` を `Set` に記録し、二度と触らない |
| 無限ループ・暴走 | 1 ページ表示あたり最大 300 クリック |
| 描画負荷 | 40ms 間隔で 1 件ずつクリック |
| 仮想スクロール | `MutationObserver` 経由の 300ms デバウンスで、スクロールにより新たに描画された行も拾う |

ページ遷移時（`pathname` 変化・`popstate`）に展開済み記録をリセットする。

`AUTO_EXPAND_SUBITEMS = false` にすると機能全体を無効化できる。

## 5. 制約事項

- Notion の DOM 構造（クラス名・属性）が変更されると動作しなくなる可能性がある
- 画面外の行は DOM に存在しないため、その場では展開できない。スクロールして描画された時点で展開される
