/*
 * rakuro-flex-hours — ブックマークレット版
 *
 * Tampermonkey が使えない環境向けの代替。
 * ラクロー（*.raku-ro.com）の勤怠ページを開いた状態でこのブックマークレットを
 * クリックすると、必要労働時間カラムを追加し、SPA 遷移を監視する常駐オブザーバーを仕掛ける。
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
    if (window.__rakuroFlexHours) {
        window.__rakuroFlexHours.rerun();
        return;
    }

    console.log('[rakuro-flex-hours] スクリプト開始');

    const STYLE_ID = 'rakuro-flex-hours-style';

    // カスタムスタイルを追加（ID で重複ガード）
    function injectStyle() {
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
            /* 既存のカラムの幅を調整（21% → 17%に縮小） */
            .timeline-table__head .th-daytime,
            .timeline-table__head .th-latenight,
            .timeline-table__head .th-break-time {
                width: 17% !important;
            }
            .td-daytime,
            .td-latenight,
            .td-break-time {
                width: 17% !important;
            }

            /* 新しいカラムの幅（12%） */
            .timeline-table__head .th-required-time {
                width: 12% !important;
            }
            .td-required-time {
                width: 12% !important;
            }
        `;
        document.head.appendChild(style);
        console.log('[rakuro-flex-hours] スタイルを追加しました');
    }

    // DOMの完全な読み込みを待つ
    function waitForElement(selector, callback, maxAttempts = 50) {
        let attempts = 0;
        const interval = setInterval(() => {
            attempts++;
            const element = document.querySelector(selector);
            if (element) {
                clearInterval(interval);
                callback();
            } else if (attempts >= maxAttempts) {
                clearInterval(interval);
                console.log('[rakuro-flex-hours] 要素が見つかりませんでした:', selector);
            }
        }, 200);
    }

    // 時間文字列（HH:MM形式）を分に変換
    function timeToMinutes(timeStr) {
        if (!timeStr || timeStr === '-') return 0;
        const parts = timeStr.split(':');
        if (parts.length !== 2) return 0;
        const hours = parseInt(parts[0], 10) || 0;
        const minutes = parseInt(parts[1], 10) || 0;
        return hours * 60 + minutes;
    }

    // 分を時間文字列（HH:MM形式）に変換
    function minutesToTime(minutes) {
        if (minutes <= 0) return '0:00';
        const hours = Math.floor(minutes / 60);
        const mins = Math.round(minutes % 60);
        return `${hours}:${mins.toString().padStart(2, '0')}`;
    }

    // 日付文字列をDateオブジェクトに変換（YYYY-MM-DD形式）
    function parseDate(dateStr) {
        return new Date(dateStr + 'T00:00:00');
    }

    // 日付ヘッダー行から休日日付のセットを構築
    // legalHolidays（法休）: 過去集計・残り日数の両方から除外
    // designatedHolidays（所休）: 残り日数のみ除外、過去の実労働時間には算入
    function buildHolidaySets() {
        const legalHolidays = new Set();
        const designatedHolidays = new Set();
        const rows = document.querySelectorAll('.timeline-table__row');
        rows.forEach(row => {
            if (row.querySelector('[data-test-id]')) return;
            const match = row.textContent.trim().match(/(\d{2})\/(\d{2})/);
            if (!match) return;
            const monthDay = `${match[1]}-${match[2]}`;
            if (row.querySelector('.date-type-legal_holiday')) {
                legalHolidays.add(monthDay);
            } else if (row.querySelector('.date-type-excess_statutory_holiday')) {
                designatedHolidays.add(monthDay);
            }
        });
        return { legalHolidays, designatedHolidays };
    }

    // 今日の日付を取得（YYYY-MM-DD形式）
    function getTodayString() {
        const today = new Date();
        const year = today.getFullYear();
        const month = (today.getMonth() + 1).toString().padStart(2, '0');
        const day = today.getDate().toString().padStart(2, '0');
        return `${year}-${month}-${day}`;
    }

    // メイン処理
    function addRequiredWorkingHours() {
        console.log('[rakuro-flex-hours] メイン処理開始');

        const timelineRows = document.querySelectorAll('.timeline-table__row');
        if (timelineRows.length === 0) return;

        let scheduledMinutes = 0;
        const allTds = document.querySelectorAll('td');
        for (let td of allTds) {
            const text = td.textContent.trim().replace(/\s+/g, ' ');
            if (text.includes('所定労働時間')) {
                const timeMatch = text.match(/(\d+):(\d+)/);
                if (timeMatch) {
                    scheduledMinutes = parseInt(timeMatch[1]) * 60 + parseInt(timeMatch[2]);
                    console.log('[rakuro-flex-hours] 所定労働時間:', minutesToTime(scheduledMinutes));
                }
                break;
            }
        }

        if (scheduledMinutes === 0) {
            console.log('[rakuro-flex-hours] 所定労働時間が見つかりませんでした。処理を中断します。');
            return;
        }

        // 終日の休暇（年休・パパ育休）の日数をカウントして所定労働時間から差し引く
        // ラクローは休暇を所定労働時間に反映しないため、スクリプト側で補正する必要がある
        // .attendance__title が対象の休暇名の行をカウント（申請時点で表示されるため承認前でも機能する）
        const STANDARD_WORK_MINUTES = 8 * 60;
        const FULL_DAY_LEAVE_TITLES = ['年休', 'パパ育休'];
        const leaveDaysByTitle = {};
        let leaveDays = 0;
        const rows_all = document.querySelectorAll('.timeline-table__row');
        rows_all.forEach(row => {
            const titleEl = row.querySelector('.attendance__title');
            if (!titleEl) return;
            const title = titleEl.textContent.trim();
            if (FULL_DAY_LEAVE_TITLES.includes(title)) {
                leaveDays++;
                leaveDaysByTitle[title] = (leaveDaysByTitle[title] || 0) + 1;
            }
        });
        if (leaveDays > 0) {
            const leaveMinutes = leaveDays * STANDARD_WORK_MINUTES;
            scheduledMinutes -= leaveMinutes;
            const breakdown = Object.entries(leaveDaysByTitle).map(([t, n]) => `${t} ${n}日`).join(', ');
            console.log('[rakuro-flex-hours] 休暇日数:', leaveDays, '(', minutesToTime(leaveMinutes), ')', breakdown);
            console.log('[rakuro-flex-hours] 補正後の所定労働時間:', minutesToTime(scheduledMinutes));
        }

        // 今日の日付を取得
        const today = getTodayString();
        console.log('[rakuro-flex-hours] 今日の日付:', today);

        const { legalHolidays, designatedHolidays } = buildHolidaySets();

        // テーブルの各行から労働時間を取得
        const rows = document.querySelectorAll('.timeline-table__row');
        let totalWorkedMinutes = 0;
        let workedDays = 0;
        let remainingDays = 0;
        let todayCountedAsRemaining = false;
        const todayDate = parseDate(today);

        rows.forEach(row => {
            const dateElement = row.querySelector('[data-test-id]');
            if (!dateElement) return;

            const dateStr = dateElement.getAttribute('data-test-id');
            if (!dateStr) return;

            const rowDate = parseDate(dateStr);
            const monthDay = dateStr.substring(5).replace('-', '-');
            const isLegalHoliday = legalHolidays.has(monthDay);
            const isDesignatedHoliday = designatedHolidays.has(monthDay);

            const breakTimeElement = row.querySelector('.td-break-time__value');
            if (!breakTimeElement) return;

            const breakTimeText = breakTimeElement.textContent.trim();
            const [workTime] = breakTimeText.split('/').map(s => s.trim());
            const workMinutes = timeToMinutes(workTime);

            if (rowDate < todayDate) {
                if (!isLegalHoliday) {
                    // 所休（所定休日）の出勤も実労働時間に算入する
                    totalWorkedMinutes += workMinutes;
                    workedDays++;
                }
            } else if (rowDate.getTime() === todayDate.getTime()) {
                // 今日の労働時間が入力済み（>0）なら、確保済みとして算入し、残り日数からは除外
                // 未入力（=0）なら、今日を残り日数にカウントして必要時間を配分する
                if (workMinutes > 0) {
                    if (!isLegalHoliday) {
                        totalWorkedMinutes += workMinutes;
                        workedDays++;
                        console.log('[rakuro-flex-hours] 今日の労働時間（入力済みのため算入）:', workTime);
                    } else {
                        console.log('[rakuro-flex-hours] 今日の労働時間（法休のため除外）:', workTime);
                    }
                } else {
                    if (!isLegalHoliday && !isDesignatedHoliday) {
                        remainingDays++;
                        todayCountedAsRemaining = true;
                    }
                }
            } else {
                if (!isLegalHoliday && !isDesignatedHoliday) {
                    remainingDays++;
                }
            }
        });

        console.log('[rakuro-flex-hours] 集計済み労働時間:', minutesToTime(totalWorkedMinutes));
        console.log('[rakuro-flex-hours] 集計済み営業日数:', workedDays);
        console.log('[rakuro-flex-hours] 残りの営業日数:', remainingDays);

        // 今後1日あたりの必要労働時間を計算
        const remainingMinutes = scheduledMinutes - totalWorkedMinutes;
        const requiredMinutesPerDay = remainingDays > 0 ? remainingMinutes / remainingDays : 0;
        const requiredTimeStr = minutesToTime(Math.max(0, requiredMinutesPerDay));

        console.log('[rakuro-flex-hours] 今後1日あたりの必要労働時間:', requiredTimeStr);

        // テーブルヘッダーに「必要労働時間」カラムを追加
        const headerBreakTime = document.querySelector('.th.th-break-time');
        if (headerBreakTime) {
            // 既に追加されていないかチェック
            if (!document.querySelector('.th-required-time')) {
                const requiredHeader = document.createElement('div');
                requiredHeader.className = 'th th-required-time';
                requiredHeader.setAttribute('data-v-dc39b466', '');
                requiredHeader.innerHTML = '<span data-v-dc39b466="">必要労働時間</span>';
                headerBreakTime.parentNode.insertBefore(requiredHeader, headerBreakTime.nextSibling);
                console.log('[rakuro-flex-hours] ヘッダーカラムを追加しました');
            }
        }

        rows.forEach((row) => {
            const dateElement = row.querySelector('[data-test-id]');
            if (!dateElement) return;

            const dateStr = dateElement.getAttribute('data-test-id');
            if (!dateStr) return;

            const rowDate = parseDate(dateStr);
            const breakTimeCell = row.querySelector('.td.td-break-time');
            const monthDay = dateStr.substring(5).replace('-', '-');
            const isLegalHoliday = legalHolidays.has(monthDay);
            const isDesignatedHoliday = designatedHolidays.has(monthDay);

            if (breakTimeCell && !row.querySelector('.td-required-time')) {
                const requiredCell = document.createElement('div');
                requiredCell.className = 'td td-required-time px-2 overflow-hidden';
                requiredCell.setAttribute('data-v-d60458cb', '');

                const isToday = rowDate.getTime() === todayDate.getTime();
                // 今日: 未入力で残り日数に算入されている場合のみ必要労働時間を表示
                // 明日以降: 営業日のみ必要労働時間を表示
                // それ以外（過去・法休・所休・今日入力済み）は "-" を表示
                let showRequired;
                if (isToday) {
                    showRequired = todayCountedAsRemaining;
                } else if (rowDate > todayDate) {
                    showRequired = !isLegalHoliday && !isDesignatedHoliday;
                } else {
                    showRequired = false;
                }

                if (showRequired) {
                    requiredCell.innerHTML = `<div class="text-center text-nowrap">${requiredTimeStr}</div>`;
                } else {
                    requiredCell.innerHTML = '<div class="text-center text-nowrap">-</div>';
                }

                breakTimeCell.parentNode.insertBefore(requiredCell, breakTimeCell.nextSibling);
            }
        });

        console.log('[rakuro-flex-hours] 完了');
    }

    // DOMの読み込みを待ってから実行
    // 複数の要素が揃うまで待つ（再試行あり）
    let retryCount = 0;
    const maxRetries = 10;

    function checkAndRun() {
        const hasRows = document.querySelectorAll('.timeline-table__row').length > 0;
        const hasTds = document.querySelectorAll('td').length > 0;
        const hasBreakTime = document.querySelectorAll('.td-break-time__value').length > 0;

        if (hasRows && hasBreakTime && hasTds) {
            addRequiredWorkingHours();
        } else if (retryCount < maxRetries) {
            // まだ揃っていないので再試行
            retryCount++;
            setTimeout(checkAndRun, 500);
        } else {
            console.log('[rakuro-flex-hours] DOM読み込みがタイムアウトしました。');
        }
    }

    injectStyle();

    // 少し遅延させて実行開始
    setTimeout(checkAndRun, 1000);

    // SPAの場合、ページ遷移を検知して再実行
    let lastUrl = location.href;
    new MutationObserver(() => {
        const url = location.href;
        if (url !== lastUrl) {
            lastUrl = url;
            console.log('[rakuro-flex-hours] ページ遷移を検知:', url);
            setTimeout(() => {
                waitForElement('.timeline-table__row', addRequiredWorkingHours);
            }, 1000);
        }
    }).observe(document, { subtree: true, childList: true });

    // 常駐ハンドルを window に保存（再クリック時の二重起動防止・再適用に使用）
    window.__rakuroFlexHours = {
        rerun: () => {
            injectStyle();
            waitForElement('.timeline-table__row', addRequiredWorkingHours);
        },
    };
})();
