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
        const total = Math.round(minutes);
        if (total <= 0) return '0:00';
        const hours = Math.floor(total / 60);
        const mins = total % 60;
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

    // 休暇の判定
    // ラクローは休暇を所定労働時間に反映しないため、スクリプト側で所定から差し引く。
    // 判定には勤怠申請の表示名（.attendance__title）を使う。申請時点で表示されるので承認前でも効く。
    const STANDARD_WORK_MINUTES = 8 * 60;
    const HALF_DAY_MINUTES = STANDARD_WORK_MINUTES / 2;
    // 終日休暇: 表示名がこの一覧と一致するか、下のパターンに当たるもの
    // （特別休暇（その他）・出産休暇・忌引休暇・育児休業 など）。休出・代休・欠勤は当たらない。
    const FULL_DAY_LEAVE_TITLES = ['年休', 'パパ育休'];
    const LEAVE_NAME_PATTERN = /休暇|休業|育休/;
    // 時間休: ラクローは表示名の末尾に「(2h)」の形で時間数を付ける（例: 「年休 (2h)」）
    const HOURLY_LEAVE_PATTERN = /[（(]\s*(\d+(?:\.\d+)?)\s*h\s*[）)]\s*$/i;
    // 半休: 表示名に午前・午後などが入るもの（実物の表示名は未確認のため推測）
    const HALF_DAY_MARK_PATTERN = /午前|午後|半休|半日|[（(]\s*(?:前|後|半|AM|PM)\s*[）)]/i;

    // 表示名から休暇の種類と、所定から差し引く分数を返す
    // kind: 'full'（終日）/ 'half'（半休）/ 'hourly'（時間休）/ 'none'（休暇ではない）
    //       'unknown'（休暇の名前を含むが、どの形か読み取れない。差し引かずに警告を出す）
    function classifyLeave(title) {
        if (!title) return { kind: 'none', minutes: 0 };
        const hourly = title.match(HOURLY_LEAVE_PATTERN);
        if (hourly) {
            return { kind: 'hourly', minutes: Math.round(parseFloat(hourly[1]) * 60) };
        }
        const isLeaveName = LEAVE_NAME_PATTERN.test(title)
            || FULL_DAY_LEAVE_TITLES.some(name => title.includes(name));
        if (isLeaveName && HALF_DAY_MARK_PATTERN.test(title)) {
            return { kind: 'half', minutes: HALF_DAY_MINUTES };
        }
        if (FULL_DAY_LEAVE_TITLES.includes(title) || LEAVE_NAME_PATTERN.test(title)) {
            return { kind: 'full', minutes: STANDARD_WORK_MINUTES };
        }
        // 「2 件」（複数の申請がまとめて表示される日）と、休暇名を含むのに上のどれにも当たらない表示名
        if (isLeaveName || /^\d+\s*件$/.test(title)) {
            return { kind: 'unknown', minutes: 0 };
        }
        return { kind: 'none', minutes: 0 };
    }

    // ページから所定労働時間（分）を取得。見つからなければ 0
    function readScheduledMinutes() {
        const allTds = document.querySelectorAll('td');
        for (const td of allTds) {
            const text = td.textContent.trim().replace(/\s+/g, ' ');
            if (text.includes('所定労働時間')) {
                const timeMatch = text.match(/(\d+):(\d+)/);
                return timeMatch ? parseInt(timeMatch[1], 10) * 60 + parseInt(timeMatch[2], 10) : 0;
            }
        }
        return 0;
    }

    // 直前に出力したログの内容。同じ結果のときはログを繰り返さない
    let lastLogKey = null;
    // この印で始まる行は console.warn で出す
    const WARN_MARK = '[warn]';

    function logOnce(lines) {
        const key = lines.join('\n');
        if (key === lastLogKey) return;
        lastLogKey = key;
        lines.forEach(line => {
            if (line.startsWith(WARN_MARK)) {
                console.warn('[rakuro-flex-hours] ' + line.slice(WARN_MARK.length));
            } else {
                console.log('[rakuro-flex-hours] ' + line);
            }
        });
    }

    // メイン処理: 計算し、必要労働時間の列を今の値に合わせる
    // 何度呼んでもよい（列が無ければ足し、あれば値だけ書き換える）
    function addRequiredWorkingHours() {
        const rows = document.querySelectorAll('.timeline-table__row');
        if (rows.length === 0) return;

        const originalScheduledMinutes = readScheduledMinutes();
        if (originalScheduledMinutes === 0) {
            logOnce(['所定労働時間が見つかりませんでした。処理を中断します。']);
            return;
        }

        const today = getTodayString();
        const todayDate = parseDate(today);
        const { legalHolidays, designatedHolidays } = buildHolidaySets();

        // データ行（日付を持つ行）を読み取る
        const days = [];
        rows.forEach(row => {
            const dateElement = row.querySelector('[data-test-id]');
            if (!dateElement) return;
            const dateStr = dateElement.getAttribute('data-test-id');
            if (!dateStr) return;

            const breakTimeElement = row.querySelector('.td-break-time__value');
            if (!breakTimeElement) return;
            const [workTime] = breakTimeElement.textContent.trim().split('/').map(s => s.trim());

            const titleEl = row.querySelector('.attendance__title');
            const title = titleEl ? titleEl.textContent.trim() : '';
            const monthDay = dateStr.substring(5);

            days.push({
                row,
                dateStr,
                date: parseDate(dateStr),
                workTime,
                workMinutes: timeToMinutes(workTime),
                title,
                leave: classifyLeave(title),
                isLegalHoliday: legalHolidays.has(monthDay),
                isDesignatedHoliday: designatedHolidays.has(monthDay),
            });
        });
        if (days.length === 0) return;

        // 休暇の分を所定労働時間から差し引く（終日 8h、半休 4h、時間休は表示の時間数）
        let leaveMinutes = 0;
        const leaveCountByLabel = {};
        const unknownTitles = [];
        days.forEach(day => {
            if (day.leave.kind === 'none') return;
            if (day.leave.kind === 'unknown') {
                unknownTitles.push(`${day.dateStr}「${day.title}」`);
                return;
            }
            leaveMinutes += day.leave.minutes;
            const unit = { full: '終日', half: '半休', hourly: '時間休' }[day.leave.kind];
            const label = `${day.title}（${unit}）`;
            leaveCountByLabel[label] = (leaveCountByLabel[label] || 0) + 1;
        });
        const scheduledMinutes = originalScheduledMinutes - leaveMinutes;

        // 実労働時間と残りの営業日数を集計する
        // 終日休暇の日は、所定から 8h を引いたので配分先（残りの営業日）には数えない
        let totalWorkedMinutes = 0;
        let workedDays = 0;
        let remainingDays = 0;
        let todayNote = null;

        days.forEach(day => {
            const isWorkday = !day.isLegalHoliday && !day.isDesignatedHoliday && day.leave.kind !== 'full';
            const isToday = day.date.getTime() === todayDate.getTime();
            day.showRequired = false;

            if (day.date < todayDate) {
                if (!day.isLegalHoliday) {
                    // 所休（所定休日）の出勤も実労働時間に算入する
                    totalWorkedMinutes += day.workMinutes;
                    workedDays++;
                }
            } else if (isToday && day.workMinutes > 0) {
                // 今日の労働時間が入力済み（>0）なら、確保済みとして算入し、残り日数からは除外
                if (!day.isLegalHoliday) {
                    totalWorkedMinutes += day.workMinutes;
                    workedDays++;
                    todayNote = `今日の労働時間（入力済みのため算入）: ${day.workTime}`;
                } else {
                    todayNote = `今日の労働時間（法休のため除外）: ${day.workTime}`;
                }
            } else if (isWorkday) {
                // 今日（未入力）と明日以降の営業日に、必要時間を配分する
                remainingDays++;
                day.showRequired = true;
            }
        });

        // 今後1日あたりの必要労働時間を計算
        const remainingMinutes = scheduledMinutes - totalWorkedMinutes;
        const requiredMinutesPerDay = remainingDays > 0 ? remainingMinutes / remainingDays : 0;
        const requiredTimeStr = minutesToTime(Math.max(0, requiredMinutesPerDay));

        const logLines = [`所定労働時間: ${minutesToTime(originalScheduledMinutes)}`];
        if (leaveMinutes > 0) {
            const breakdown = Object.entries(leaveCountByLabel).map(([t, n]) => `${t} ${n}日`).join(', ');
            logLines.push(`休暇: ${minutesToTime(leaveMinutes)} （${breakdown}）`);
            logLines.push(`補正後の所定労働時間: ${minutesToTime(scheduledMinutes)}`);
        }
        if (unknownTitles.length > 0) {
            logLines.push(`${WARN_MARK}休暇の種類を読み取れず、所定から引いていない日があります: ${unknownTitles.join(', ')}`);
        }
        logLines.push(`今日の日付: ${today}`);
        if (todayNote) logLines.push(todayNote);
        logLines.push(`集計済み労働時間: ${minutesToTime(totalWorkedMinutes)}`);
        logLines.push(`集計済み営業日数: ${workedDays}`);
        logLines.push(`残りの営業日数: ${remainingDays}`);
        logLines.push(`今後1日あたりの必要労働時間: ${requiredTimeStr}`);
        logOnce(logLines);

        // テーブルヘッダーに「必要労働時間」カラムを追加
        const headerBreakTime = document.querySelector('.th.th-break-time');
        if (headerBreakTime && !document.querySelector('.th-required-time')) {
            const requiredHeader = document.createElement('div');
            requiredHeader.className = 'th th-required-time';
            requiredHeader.setAttribute('data-v-dc39b466', '');
            requiredHeader.innerHTML = '<span data-v-dc39b466="">必要労働時間</span>';
            headerBreakTime.parentNode.insertBefore(requiredHeader, headerBreakTime.nextSibling);
        }

        // 各行のセルを今の値に合わせる
        // 値が変わったときだけ書き換える（書き換えは DOM の監視を起こすため、同じ値なら何もしない）
        days.forEach(day => {
            const text = day.showRequired ? requiredTimeStr : '-';
            let valueEl = day.row.querySelector('.td-required-time > div');
            if (!valueEl) {
                const breakTimeCell = day.row.querySelector('.td.td-break-time');
                if (!breakTimeCell) return;
                const oldCell = day.row.querySelector('.td-required-time');
                if (oldCell) oldCell.remove();
                const requiredCell = document.createElement('div');
                requiredCell.className = 'td td-required-time px-2 overflow-hidden';
                requiredCell.setAttribute('data-v-d60458cb', '');
                valueEl = document.createElement('div');
                valueEl.className = 'text-center text-nowrap';
                requiredCell.appendChild(valueEl);
                breakTimeCell.parentNode.insertBefore(requiredCell, breakTimeCell.nextSibling);
            }
            if (valueEl.textContent !== text) valueEl.textContent = text;
        });
    }

    // 再計算の予約。短時間に何度呼ばれても、最後の呼び出しから少し待って 1 回だけ実行する
    let scheduleTimer = null;
    function scheduleRun() {
        clearTimeout(scheduleTimer);
        scheduleTimer = setTimeout(() => {
            if (document.querySelector('.timeline-table__row .td-break-time__value')) {
                addRequiredWorkingHours();
            }
        }, 300);
    }

    // ページの変化を監視して再計算する
    // ・初回の描画待ち ・月の切り替え（SPA 遷移）・ラクロー側で労働時間や勤怠申請を直したとき
    // のどれも、DOM の変化として拾える
    new MutationObserver(scheduleRun).observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
    });

    injectStyle();
    scheduleRun();

    // 常駐ハンドルを window に保存（再クリック時の二重起動防止・再適用に使用）
    // 再クリックでは、同じ結果でもログをもう一度出す
    window.__rakuroFlexHours = {
        rerun: () => {
            injectStyle();
            lastLogKey = null;
            scheduleRun();
        },
    };
})();
