/*
 * notion-clean-page-controls — ブックマークレット版
 *
 * Tampermonkey が使えない環境向けの代替。
 * Notion ページを開いた状態でこのブックマークレットをクリックすると、
 * SPA の遷移を監視する常駐オブザーバーを仕掛け、以降の操作にも追従する。
 *
 * 注意:
 * - タブをリロードすると常駐は解除されるため、その都度もう一度クリックする。
 * - 複数回クリックしても二重起動しないようガード済み（再クリックは再適用のみ）。
 *
 * このファイルはブックマークレット文字列の「元ソース」。
 * 実際にブックマークへ登録する `javascript:...` は bookmarklet.txt を参照。
 */
(function() {
    'use strict';

    // 既に常駐済みなら、再適用だけして二重起動を防ぐ
    if (window.__nppcCleanControls) {
        window.__nppcCleanControls.sync();
        return;
    }

    const TIMELINE_PAGE_ID = '<timeline-page-id>';

    const PAGE_CLEANUP_TARGETS = [
        TIMELINE_PAGE_ID,
        '<your-page-id>',
    ];

    const STYLE_ID_PAGE = 'notion-clean-page-controls-style-page';
    const STYLE_ID_TIMELINE = 'notion-clean-page-controls-style-timeline';

    const CSS_PAGE = `
        /* ページ幅を狭める */
        .layout.layout-wide {
            --margin-width: 60px !important;
        }

        /* ページ上部コントロールのボタン類を非表示 */
        .notion-page-controls {
            padding-top: 30px !important;
        }
        .notion-page-controls > div[role="button"],
        .notion-page-controls > [data-popup-origin] {
            display: none !important;
        }

        /* ページアイコン非表示（日英両対応） */
        .notion-record-icon[aria-label*="page icon"],
        .notion-record-icon[aria-label*="ページアイコン"] {
            display: none !important;
        }
    `;

    const CSS_TIMELINE = `
        /* 親タスク: 左パネルのタスク名を太字に */
        .notion-timeline-view .notion-collection-item[data-parent-task] [data-col-index="0"] [data-testid="property-value"] span {
            font-weight: 700 !important;
        }

        /* 子タスク: 横ボーダーを消して子タスク同士を一体化（最後の子タスクは残す） */
        .notion-collection-item[data-child-task]:not([data-last-child-task]) .notion-table-view-row {
            border-bottom: none !important;
        }

        /* 子タスク: タスク名列（最後のカラム）に「-」マーカー＋控えめな文字色 */
        .notion-collection-item[data-child-task] .notion-table-view-cell:last-child [data-testid="property-value"] {
            padding-inline-start: 20px !important;
            color: var(--c-texSec) !important;
            position: relative !important;
        }
        .notion-collection-item[data-child-task] .notion-table-view-cell:last-child [data-testid="property-value"]::before {
            content: "-" !important;
            position: absolute !important;
            inset-inline-start: 8px !important;
            color: var(--c-texTer) !important;
        }

        /* 子タスク: 左パネルの矢印アイコン・親タスク名を縮小 */
        .notion-collection-item:has(.arrowTurnLeftUpSmall) [data-popup-origin] .arrowTurnLeftUpSmall {
            width: 12px !important;
            height: 12px !important;
        }
        .notion-collection-item:has(.arrowTurnLeftUpSmall) [data-popup-origin] div[style*="font-size"] {
            font-size: 10px !important;
            line-height: 14px !important;
        }

        /* 親タスクと子タスクを繋ぐ線・依存線を薄く。消さずに存在だけ分かる濃さにする。
           線を描く SVG だけ class を持たない（アイコン類は必ず class を持つ）ので判別できる。
           z-index の指定は旧実装向けの保険。濃さは opacity の値で調整する。 */
        .notion-timeline-view svg:not([class]),
        .notion-timeline-view svg[style*="z-index: 83"] {
            opacity: 0.15 !important;
        }

        /* タイムラインバー上の親ページ名ラベルを非表示（日英両対応） */
        .notion-timeline-view [aria-label*="親ページ"]:not(.notion-collection-item *),
        .notion-timeline-view [aria-label*="parent page"]:not(.notion-collection-item *),
        .notion-timeline-view [data-popup-origin]:has(.arrowTurnLeftUpSmall):not(.notion-collection-item *) {
            display: none !important;
        }

        /* タイムラインバー上のタスク名を小さくグレー表示 */
        .notion-timeline-item-properties, .notion-timeline-item-properties * {
            font-size: 12px !important;
            color: rgba(255, 255, 255, 0.3) !important;
        }
        /* タイムラインバー上のステータス: テキストとバッジ背景を消し、色付きドットのみ残す */
        .notion-timeline-item-properties > div:nth-child(2) span {
            display: none !important;
        }
        .notion-timeline-item-properties > div:nth-child(2) div[style*="border-radius: 9px"] {
            background: transparent !important;
            padding-inline: 0 !important;
        }
        .notion-timeline-item-properties > div:nth-child(2) div[style*="border-radius: 99px"] {
            width: 10px !important;
            height: 10px !important;
        }
        .notion-timeline-item-properties > div:nth-child(2) {
            margin-inline-start: -6px !important;
        }

        /* 左パネルの条件付きカラー背景を透明化 */
        .notion-timeline-view .notion-collection-item .notion-table-view-row {
            background: transparent !important;
        }

        /* 全タイムラインバーを少し狭める */
        .notion-timeline-item-row .notion-timeline-item {
            height: 24px !important;
            margin-top: 5px !important;
            margin-bottom: 5px !important;
        }

        /* 親タスク: タイムラインバー上のプロパティ（タスク名・ステータス）を非表示 */
        .notion-timeline-item-row[data-parent-task] .notion-timeline-item-properties {
            display: none !important;
        }

        /* 親タスク: タイムラインバーを細く（期間だけ把握できればよい） */
        .notion-timeline-item-row[data-parent-task] .notion-timeline-item {
            height: 14px !important;
            margin-top: 10px !important;
            margin-bottom: 10px !important;
        }

        /* タイムライン上部の浮遊ナビバー非表示（「カレンダーで管理」「月」「< 今日 >」） */
        .notion-timeline-view div[style*="sticky-horizontal-offset"] {
            display: none !important;
        }

        /* リンクドデータベースのヘッダー右パディングを除去してツールバーを右端まで広げる */
        div[data-content-editable-void="true"]:has(.notion-collection_view-block) {
            padding-right: 0px !important;
        }
    `;

    function isPageCleanupTarget() {
        return PAGE_CLEANUP_TARGETS.some(id => location.pathname.includes(id));
    }

    function isTimelinePage() {
        return location.pathname.includes(TIMELINE_PAGE_ID);
    }

    function injectStyle(id, css) {
        if (document.getElementById(id)) return;
        const style = document.createElement('style');
        style.id = id;
        style.textContent = css;
        document.head.appendChild(style);
    }

    function removeStyle(id) {
        const el = document.getElementById(id);
        if (el) el.remove();
    }

    function markTaskHierarchy() {
        document.querySelectorAll('.notion-timeline-view').forEach((view) => {
            const items = view.querySelectorAll('.notion-collection-item');
            const parentBlockIds = new Set();

            items.forEach((item) => {
                item.removeAttribute('data-parent-task');
                item.removeAttribute('data-child-task');
                item.removeAttribute('data-last-child-task');
            });

            items.forEach((item) => {
                const isChild = !!item.querySelector('.arrowTurnLeftUpSmall');
                if (isChild) {
                    item.setAttribute('data-child-task', '');
                    const next = item.nextElementSibling;
                    const nextIsChild = next && next.classList.contains('notion-collection-item') && next.querySelector('.arrowTurnLeftUpSmall');
                    if (!nextIsChild) {
                        item.setAttribute('data-last-child-task', '');
                    }
                    return;
                }
                const next = item.nextElementSibling;
                if (next && next.classList.contains('notion-collection-item') && next.querySelector('.arrowTurnLeftUpSmall')) {
                    parentBlockIds.add(item.getAttribute('data-block-id'));
                    item.setAttribute('data-parent-task', '');
                }
            });

            view.querySelectorAll('.notion-timeline-item-row').forEach((row) => {
                const ti = row.querySelector('.notion-timeline-item');
                if (ti && parentBlockIds.has(ti.getAttribute('data-block-id'))) {
                    row.setAttribute('data-parent-task', '');
                } else {
                    row.removeAttribute('data-parent-task');
                }
            });
        });
    }

    /* --- サブアイテムの自動展開 ---
     * サブアイテムのトグル（role="button" + aria-expanded + キャレット）をクリックし、
     * 子タスクを持つ親タスクのネストを自動で開く。
     * ページを開くリンク（<a href="/p/...">）とは別要素なので誤爆しない。
     * 画面外の行は DOM に無いため展開できない。スクロールで現れた時点で処理する。 */
    const AUTO_EXPAND_SUBITEMS = true;
    const EXPAND_MAX_CLICKS = 300;      // 暴走防止の上限（ページ表示 1 回あたり）
    const EXPAND_MAX_ATTEMPTS = 3;      // 同じ行を再試行する上限
    const EXPAND_ABORT_AFTER = 5;       // 1 件も展開できないまま停止するクリック数
    const EXPAND_CLICK_INTERVAL = 40;   // 連続クリックの間隔 (ms)
    const EXPAND_VERIFY_DELAY = 700;    // クリック後、展開されたか確認するまでの待ち (ms)
    const EXPAND_NEXT_PASS_DELAY = 800; // 展開後に再走査するまでの待ち (ms)
    const INDENT_TOLERANCE = 6;         // 同じ階層とみなすインデントの差 (px)
    const CARET_FILL_WITH_SUBITEMS = '--c-icoPri';  // 子タスクを持つ行のキャレットの色
    const SIGNAL_MAX_WAIT_PASSES = 5;   // キャレットの色が確定するまで待つ走査回数
    const SIGNAL_RETRY_DELAY = 800;     // 色を待つ間の再走査の間隔 (ms)

    const expandedBlockIds = new Set(); // 展開できたと確認した行。手動で閉じても再展開しない
    const confirmedParentIds = new Set(); // 色で判別できた状態で展開に成功した行 = 親タスク確定
    const expandAttempts = new Map();   // 行ごとのクリック回数。反応しない行を諦めるため
    let signalReady = false;            // 今のパスでキャレットの色による判別ができているか
    let noSignalPasses = 0;
    let warnedNoSignal = false;
    let expandClickCount = 0;
    let expandVerified = false;         // 1 件でも展開に成功したか
    let expandAborted = false;          // 想定外の挙動を検知したら以降は何もしない
    let expandRunning = false;
    let warnedNoLeftPanel = false;

    // キャレットアイコンを持つトグルだけを対象にし、他のボタンには触れない
    function toggleIn(el) {
        return el ? el.querySelector('[role="button"][aria-expanded]:has(.arrowCaretDownFillSmall)') : null;
    }

    function leftPanelRow(blockId) {
        return document.querySelector(`.notion-timeline-view .notion-collection-item[data-block-id="${blockId}"]`);
    }

    function timelineBar(blockId) {
        return document.querySelector(`.notion-timeline-view .notion-timeline-item[data-block-id="${blockId}"]`);
    }

    // 左パネルの行を優先する。タイムラインバーは横スクロールの範囲外だと描画されていない
    function findToggle(blockId) {
        return toggleIn(leftPanelRow(blockId)) || toggleIn(timelineBar(blockId));
    }

    function toggleStateOf(blockId) {
        const btn = findToggle(blockId);    // null = 仮想スクロールで DOM から消えた
        return btn ? btn.getAttribute('aria-expanded') : null;
    }

    /* 行のインデント量。タスク名セルはトグルの手前にスペーサー div を持ち、その幅が
     * インデント量そのもの（親タスク = 4px）。
     *   <div data-col-index="0"><div style="display:flex"><div style="width:4px"></div><トグル>…
     * 描画位置を測るより安定する。 */
    function rowIndent(row) {
        const cell = row.querySelector('[data-col-index="0"]');
        if (!cell) return null;
        const toggle = cell.querySelector('[role="button"][aria-expanded]:has(.arrowCaretDownFillSmall)');
        const spacer = toggle && toggle.previousElementSibling;
        const width = spacer ? parseFloat(spacer.style.width) : NaN;
        return Number.isFinite(width) ? width : null;
    }

    // Notion はキャレットの色で子タスクの有無を描き分けている（あり = --c-icoPri）。
    // ホバーやコメントの有無では変化しない。
    function hasSubItems(row) {
        const svg = row.querySelector('[data-col-index="0"] .arrowCaretDownFillSmall');
        return !!svg && (svg.getAttribute('style') || '').includes(CARET_FILL_WITH_SUBITEMS);
    }

    /* 左パネルの行を走査して 2 つの集合を返す。
     *   topLevelIds … 最も浅い行 = 親タスク
     *   parentIds   … そのうち子タスクを持つ行（展開対象）
     * 左パネルを使うのは、タイムラインバーが横スクロールの範囲外だと描画されないため。 */
    function scanRows() {
        const rows = [];
        document.querySelectorAll('.notion-timeline-view .notion-collection-item').forEach((row) => {
            const id = row.getAttribute('data-block-id');
            const indent = id ? rowIndent(row) : null;
            if (indent !== null) rows.push({ id, indent, subItems: hasSubItems(row) });
        });

        if (!rows.length) {
            if (!warnedNoLeftPanel) {
                warnedNoLeftPanel = true;
                console.warn('[notion-clean-page-controls] 左パネルの行が見つからないため、サブアイテムの自動展開を見送りました');
            }
            return null;
        }

        const minIndent = Math.min(...rows.map(r => r.indent));
        const topLevelIds = new Set();
        const parentIds = new Set();
        rows.forEach((r) => {
            if (r.indent > minIndent + INDENT_TOLERANCE) return;
            topLevelIds.add(r.id);
            if (r.subItems) parentIds.add(r.id);
        });

        expandedBlockIds.forEach(id => topLevelIds.add(id));
        // 色で判別できた状態で展開できた行は親タスク確定。以降の判定がぶれても外さない
        confirmedParentIds.forEach((id) => {
            topLevelIds.add(id);
            parentIds.add(id);
        });

        if (parentIds.size) {
            noSignalPasses = 0;
            return { topLevelIds, parentIds };
        }

        /* キャレットの色は行の描画より遅れて確定する（Notion がサブアイテムの情報を
         * 取得してから色が付く）。1 件も見つからないうちに諦めると全件展開に倒れ、
         * その結果が「親タスク確定」として記録されて戻らなくなるため、数回待つ。 */
        noSignalPasses++;
        if (noSignalPasses <= SIGNAL_MAX_WAIT_PASSES) {
            return { topLevelIds, parentIds: null };
        }

        if (!warnedNoSignal) {
            warnedNoSignal = true;
            console.warn('[notion-clean-page-controls] 子タスクの有無を判別できないため、親タスク全件を展開します');
        }
        return { topLevelIds, parentIds: topLevelIds };
    }

    // 階層を表す属性を付ける。トグルは親タスク・子タスクとも表示したまま
    // （子タスクの下に孫タスクを作ることがあるため）。いまは CSS から参照していない
    //   data-nested-child … 子タスク
    //   data-no-subitems  … 子タスクを持たない親タスク（押しても何も起きない）
    function markNesting(topLevelIds, parentIds) {
        const subItemSignalAvailable = parentIds !== topLevelIds;
        document.querySelectorAll('.notion-timeline-view .notion-timeline-item, .notion-timeline-view .notion-collection-item').forEach((el) => {
            const id = el.getAttribute('data-block-id');
            const isTopLevel = !!id && topLevelIds.has(id);

            if (id && !isTopLevel) {
                el.setAttribute('data-nested-child', '');
            } else {
                el.removeAttribute('data-nested-child');
            }

            if (isTopLevel && subItemSignalAvailable && !parentIds.has(id)) {
                el.setAttribute('data-no-subitems', '');
            } else {
                el.removeAttribute('data-no-subitems');
            }
        });
    }

    // 開くのは「子タスクを持つ親タスク」のトグルだけ
    function collectCollapsedToggles(parentIds) {
        const ids = [];
        parentIds.forEach((id) => {
            if (expandedBlockIds.has(id)) return;
            if ((expandAttempts.get(id) || 0) >= EXPAND_MAX_ATTEMPTS) return;
            const btn = findToggle(id);
            if (btn && btn.getAttribute('aria-expanded') === 'false') ids.push(id);
        });
        return ids;
    }

    function expandSubItems(parentIds) {
        if (!AUTO_EXPAND_SUBITEMS || expandAborted || expandRunning || !parentIds) return;
        const queue = collectCollapsedToggles(parentIds);
        if (!queue.length) return;

        expandRunning = true;
        const attempted = [];

        function finish() {
            // クリック直後は Notion 側の再描画が終わっていないため、まとめて後から結果を確認する
            setTimeout(() => {
                attempted.forEach((id) => {
                    if (toggleStateOf(id) === 'false') return;
                    expandedBlockIds.add(id);
                    // 色で判別できていた場合だけ「親タスク確定」に昇格させる。
                    // 全件展開のフォールバック中の結果を記録すると、そこから戻れなくなる
                    if (signalReady) confirmedParentIds.add(id);
                });
                if (attempted.some(id => expandedBlockIds.has(id))) expandVerified = true;

                // 1 件も展開できないままクリックが続くなら、ボタンの誤認とみなして停止する
                if (!expandVerified && expandClickCount >= EXPAND_ABORT_AFTER) {
                    expandAborted = true;
                    console.warn('[notion-clean-page-controls] サブアイテムの自動展開を停止しました（トグルが反応しません）');
                }

                expandRunning = false;
                // 展開で増えた行・仮想スクロールで現れた行・反応しなかった行を拾い直す。
                // 対象がなくなれば expandSubItems が即 return するのでここで自然に止まる
                if (!expandAborted) setTimeout(refreshNesting, EXPAND_NEXT_PASS_DELAY);
            }, EXPAND_VERIFY_DELAY);
        }

        function step() {
            if (!queue.length || expandClickCount >= EXPAND_MAX_CLICKS) {
                finish();
                return;
            }

            const id = queue.shift();
            const btn = findToggle(id);
            if (!btn || btn.getAttribute('aria-expanded') !== 'false') {
                step();
                return;
            }

            btn.click();
            attempted.push(id);
            expandAttempts.set(id, (expandAttempts.get(id) || 0) + 1);
            expandClickCount++;
            setTimeout(step, EXPAND_CLICK_INTERVAL);
        }

        step();
    }

    let signalRetryTimer = null;
    function scheduleSignalRetry() {
        if (signalRetryTimer) return;
        signalRetryTimer = setTimeout(() => {
            signalRetryTimer = null;
            refreshNesting();
        }, SIGNAL_RETRY_DELAY);
    }

    function refreshNesting() {
        const scan = scanRows();
        if (!scan) return;

        // 子タスクの有無がまだ判別できない。展開はせず、色が付くのを待つ
        if (!scan.parentIds) {
            signalReady = false;
            markNesting(scan.topLevelIds, scan.topLevelIds);
            scheduleSignalRetry();
            return;
        }

        signalReady = scan.parentIds !== scan.topLevelIds;
        markNesting(scan.topLevelIds, scan.parentIds);
        expandSubItems(scan.parentIds);
    }

    function resetExpandState() {
        expandedBlockIds.clear();
        confirmedParentIds.clear();
        expandAttempts.clear();
        expandClickCount = 0;
        expandVerified = false;
        expandAborted = false;
        signalReady = false;
        noSignalPasses = 0;
        warnedNoSignal = false;
        if (signalRetryTimer) {
            clearTimeout(signalRetryTimer);
            signalRetryTimer = null;
        }
    }

    let markTimer = null;
    function scheduleMarkTaskHierarchy() {
        if (markTimer) return;
        markTimer = setTimeout(() => {
            markTimer = null;
            markTaskHierarchy();
            refreshNesting();
        }, 300);
    }

    function sync() {
        if (isPageCleanupTarget()) {
            injectStyle(STYLE_ID_PAGE, CSS_PAGE);
        } else {
            removeStyle(STYLE_ID_PAGE);
        }

        if (isTimelinePage()) {
            injectStyle(STYLE_ID_TIMELINE, CSS_TIMELINE);
            scheduleMarkTaskHierarchy();
        } else {
            removeStyle(STYLE_ID_TIMELINE);
        }
    }

    let mainObserver = null;

    function startMainObserver() {
        if (mainObserver) return;
        let lastPath = location.pathname;
        mainObserver = new MutationObserver(() => {
            if (location.pathname !== lastPath) {
                lastPath = location.pathname;
                resetExpandState();
                sync();
            } else if (isTimelinePage()) {
                scheduleMarkTaskHierarchy();
            }
        });
        mainObserver.observe(document.body, { childList: true, subtree: true });
        window.addEventListener('popstate', () => {
            resetExpandState();
            sync();
        });
    }

    // 常駐ハンドルを window に保存（再クリック時の二重起動防止に使用）
    window.__nppcCleanControls = { sync };

    sync();
    startMainObserver();
})();
