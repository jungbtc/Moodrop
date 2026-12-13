// SPDX-License-Identifier: GPL-3.0-only
globalThis.MoodropCollector = (function (command) {
    'use strict';
    // Run in the main frame's isolated content world. No network, cookies or page state APIs.
    const route = location.origin + location.pathname;
    const out = {title: '', url: route, items: [], atEnd: true, blocked: false, reason: '', expected: 0};
    const key = Symbol.for('moodrop.pinterest.scroll.v1');
    const saved = window[key];
    const page = document.scrollingElement || document.documentElement;
    function move(el, y) {
        if (el === page) window.scrollTo({top: y, behavior: 'instant'});
        else el.scrollTo({top: y, behavior: 'instant'});
    }
    if (command === 'restore') {
        delete window[key];
        if (saved && saved.route === route && saved.root.isConnected) move(saved.root, saved.top);
        return out;
    }

    const stop = reason => Object.assign(out, {blocked: true, reason});
    const pinterest = u => u.protocol === 'https:' && !u.port && !u.username && !u.password &&
        /(^|\.)pinterest\.(?:com|ca|cl|at|ch|de|es|fr|ie|it|jp|pt|se|dk|nz|ru|ph|pl|hu|no|fi|in|id|be|nl|cz|sk|ro|gr|kr|tw|co\.(?:uk|kr|nz|in|za|id|jp)|com\.(?:au|br|mx|pt|tr|tw|ph|co|ar|vn))$/i.test(u.hostname);
    const pinID = path => (path.match(/^\/pin\/(?:[^/]*--)?([0-9]{1,30}|e[0-9]+_[a-zA-Z0-9_-]{8,200})(?:\/|$)/i) || [])[1];
    const detail = pinID(location.pathname);
    const components = location.pathname.split('/').filter(Boolean);
    const reserved = /^(?:pin|pins|ideas|search|today|explore|business|shopping|settings|login|logout|join|signup|auth|help|about|conversation|conversations|notifications|invites|pin-creation-tool|pin-builder|_.*)$/i;
    if (!pinterest(location) || (!detail && (components.length < 2 || components.length > 3 ||
        reserved.test(components[0]) || /^_(?:saved|created|profile|boards)$/i.test(components[1])))) {
        return stop('저장하려는 보드나 섹션, 개별 핀을 먼저 열어 주세요.');
    }
    if (command === 'next' && saved && saved.route !== route)
        return stop('페이지가 바뀌었어요. 원하는 보드에서 다시 시작해 주세요.');

    const clean = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const visible = el => {
        if (!el || el.closest('[hidden], [aria-hidden="true"]')) return false;
        const box = el.getBoundingClientRect();
        if (box.width <= 0 || box.height <= 0) return false;
        if (el.checkVisibility) return el.checkVisibility({checkOpacity: true, checkVisibilityCSS: true});
        const style = getComputedStyle(el);
        return style.visibility !== 'hidden' && style.opacity !== '0';
    };
    const firstVisible = (base, selector) => Array.from(base.querySelectorAll(selector)).find(visible);
    const gates = 'dialog[open], [aria-modal="true"], [role=dialog], [data-test-id*="signup-modal" i], [data-test-id*="login-modal" i], [data-test-id="login-page"]';
    for (const el of document.querySelectorAll(gates)) {
        if (visible(el) && (el.querySelector('input[type=password], input[type=email], form[action*="login"]') ||
            /log ?in|sign ?up|sign ?in|로그인|가입하기|회원가입/i.test(el.textContent + ' ' + el.getAttribute('data-test-id'))))
            return stop('Pinterest에서 로그인한 뒤 보드를 다시 열어 주세요.');
    }
    if (firstVisible(document, 'iframe[src*="captcha" i][title*="challenge" i], [data-test-id="challenge-page"]'))
        return stop('Pinterest에서 요청한 확인을 마친 뒤 다시 시도해 주세요.');

    const main = document.querySelector('main, [role=main]') || document;
    const boardSelector = '[data-test-id="board-feed"], [data-test-id="board-grid"], [data-test-id="board-pins"], [data-test-id="board-pin-grid"], [data-test-id="section-feed"], [data-test-id="section-grid"]';
    const grid = '[data-test-id="pinGrid"], [data-test-id="pin-grid"], [data-test-id="masonry-container"], [data-grid-item="true"]';
    const cardSelector = '[data-test-id="pin"], [data-test-id="pinWrapper"], [data-grid-item="true"], [data-pin-id]';
    const closeup = '[data-test-id*="closeup-image" i], [data-test-id*="closeup-body-image" i], [data-test-id="pin-closeup"], [data-test-id="closeupContainer"], [data-test-id="pin-detail"]';
    const related = '[data-test-id*="related-pin" i], [data-test-id*="relatedPin" i], [data-test-id*="recommend" i], [data-test-id*="more-like-this" i], [data-test-id*="more-ideas" i], [data-test-id*="similar-pin" i], [data-test-id="ideas-for-you"]';
    const ad = '[data-promoted="true"], [data-test-id*="promoted" i], [data-test-id*="sponsored" i], [data-test-id="ad"], [data-test-id^="ad-"], [data-test-id="pin-ad"], [aria-label^="Promoted by" i], [aria-label="광고"]';
    const exclude = 'nav, footer, aside, [role=navigation], [data-test-id*="avatar" i], [data-test-id*="profile-image" i], [data-test-id*="board-cover" i], [data-test-id*="board-card" i], [data-test-id*="section-cover" i], [data-test-id*="section-card" i], [data-test-id="board-header"], [data-test-id="boardHeader"]';
    const media = 'img, video[poster]';
    const board = detail ? document : Array.from(main.querySelectorAll(boardSelector)).find(el => el.querySelector(media)) || main;
    const heading = firstVisible(detail ? document : main, detail ? 'h1' : '[data-test-id="board-name"] h1, [data-test-id="section-name"] h1, h1');
    let slug = components.at(-1) || '';
    try { slug = decodeURIComponent(slug).replace(/[-_]+/g, ' '); } catch {}
    const pageTitle = clean(document.title).replace(/^\(\d+\)\s*/, '').replace(/\s*[-–—|·]?\s*Pinterest\s*$/i, '').trim();
    out.title = clean(heading?.textContent) || pageTitle || (detail ? 'Pin ' + detail : clean(slug));
    if (detail) {
        out.expected = 1;
    } else {
        // A count in a section cover or pin caption is not the total for this board.
        const countTags = '[data-test-id*="pin-count" i], [data-test-id*="pinCount" i]';
        const labels = Array.from(document.querySelectorAll(countTags + ', [data-test-id="board-header"], [data-test-id="boardHeader"], [data-test-id="section-header"]'));
        if (heading) labels.push(heading.parentElement, heading.parentElement?.parentElement, heading.closest('header'));
        for (const el of labels) {
            if (!visible(el) || el.closest(cardSelector + ', [data-test-id*="section-card" i], [data-test-id*="board-card" i]') ||
                el.querySelector('a[href*="/pin/"], [data-grid-item="true"]')) continue;
            const text = clean(el.innerText || el.textContent);
            const digits = text.match(/(?:^|[^\d.,])(\d{1,3}(?:[,\s.]\d{3})+|\d+)\s*(?:pins?\b|개(?:의)?\s*핀)/i) ||
                text.match(/(?:핀|아이디어|pins?\b)\s*[:·]?\s*(\d{1,3}(?:[,\s.]\d{3})+|\d+)\s*개/i) ||
                (el.matches(countTags) && text.match(/^(\d{1,3}(?:[,\s.]\d{3})+|\d+)$/));
            if (digits) {
                out.expected = Math.min(Number(digits[1].replace(/\D/g, '')), 10000000);
                break;
            }
        }
    }

    // Some layouts scroll a nested feed instead of the document.
    function scroller() {
        const anchor = board.querySelector('a[href*="/pin/"] img, [data-grid-item="true"] img, [data-test-id="pin"] img') || heading || board;
        for (let p = anchor.parentElement; p && p !== document.body && p !== page; p = p.parentElement) {
            if (p.clientHeight > 120 && p.scrollHeight > p.clientHeight && /auto|scroll|overlay/.test(getComputedStyle(p).overflowY))
                return p;
        }
        return page;
    }
    const root = command === 'next' && saved?.root.isConnected &&
        (saved.root !== page || page.scrollHeight > window.innerHeight) ? saved.root : scroller();
    if (command === 'next' && saved && saved.root !== root) {
        // On a cold load the first grid and its own scroll container can appear late.
        window[key] = {route, root, top: root.scrollTop};
        if (!detail) move(root, 0);
    }
    const viewport = root === page ? window.innerHeight : root.clientHeight;
    const top = root.scrollTop;
    const origin = root === page ? {left: 0, top: 0} : root.getBoundingClientRect();
    if (command === 'start') {
        window[key] = {route, root, top};
        if (!detail) move(root, 0);
        out.atEnd = false;
        return out;
    }

    // A long board often continues into a separate, infinite suggestions feed.
    const headingPattern = /^(?:(?:find )?more (?:ideas|like this|to explore)|(?:find )?ideas for (?:you|this)|related pins?|similar pins?|you might also like|inspired by (?:this|your)|recommended for you|더 많은 아이디어|비슷한 아이디어|이와 (?:비슷|유사)한|추천 (?:아이디어|핀|콘텐츠)|회원님을 위한 추천|회원님이 좋아할|이 보드에 어울리는|보드에 어울리는|이런 아이디어는)/i;
    let boundary = Infinity;
    for (const el of main.querySelectorAll('h2, h3, h4, [role=heading], ' + related)) {
        if (el === heading || el.closest(cardSelector + ', nav, header, button, a[href], [role=tab], [role=tablist], [data-test-id="board-header"]')) continue;
        if (!headingPattern.test(clean(el.textContent)) && (!el.matches(related) || !el.querySelector('a[href*="/pin/"]'))) continue;
        if (visible(el)) boundary = Math.min(boundary, el.getBoundingClientRect().top);
    }
    // Some layouts render the same divider as plain text without heading semantics.
    if (boundary === Infinity && !detail) {
        const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
        for (let n; (n = walker.nextNode());) {
            if (!headingPattern.test(n.nodeValue.trim())) continue;
            const p = n.parentElement;
            if (p && p !== heading && !p.closest(cardSelector + ', h1, nav, header, button, a[href], [role=tab], [role=tablist], [data-test-id="board-header"]') && visible(p))
                boundary = Math.min(boundary, p.getBoundingClientRect().top);
        }
    }

    function linkID(a) {
        if (!a) return;
        try {
            const u = new URL(a.getAttribute('href'), route);
            if (pinterest(u)) return pinID(u.pathname);
        } catch {}
    }
    function sources(img) {
        const found = new Map();
        function add(src, size = '') {
            if (!src || src.length > 8192) return;
            let u;
            try { u = new URL(src, route); } catch { return; }
            if (u.protocol !== 'https:' || u.port || u.username || u.password || !/(^|\.)pinimg\.com$/i.test(u.hostname)) return;
            if (/^\/(?:\d+x\d+_RS|avatars?|useravatars?|profile|favicons?|logos?)\//i.test(u.pathname) ||
                /\.(?:svg|ico|mp4|m3u8)$/i.test(u.pathname)) return;
            u.hash = '';
            const width = Number(u.pathname.match(/^\/(\d{1,5})x/i)?.[1]);
            if (width && width < 100) return;
            const descriptor = parseFloat(size) * (size.endsWith('x') ? 250 : 1);
            const score = /^\/originals\//i.test(u.pathname) ? 1000000 : width || descriptor || 0;
            found.set(u.href, Math.max(score, found.get(u.href) || 0));
        }
        function srcset(node) {
            const set = node.getAttribute('srcset') || node.getAttribute('data-srcset') || '';
            for (const pair of set.split(',')) add(...pair.trim().split(/\s+/));
        }
        srcset(img);
        img.closest('picture')?.querySelectorAll('source[srcset]').forEach(srcset);
        add(img.currentSrc);
        add(img.getAttribute('src'));
        add(img.getAttribute('data-src'));
        add(img.getAttribute('poster'));
        return Array.from(found).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([url]) => url);
    }

    // Some Pinterest layouts use a button instead of a link. A stable local ID
    // deduplicates those images. Keep the actual board link for attribution.
    function imageKey(src) {
        const path = new URL(src).pathname.split('/').pop();
        let a = 2166136261, b = 5381;
        for (const ch of path) {
            a = Math.imul(a ^ ch.charCodeAt(0), 16777619);
            b = Math.imul(b, 33) ^ ch.charCodeAt(0);
        }
        return 'img-' + [a,b].map(v => (v >>> 0).toString(16).padStart(8,'0')).join('');
    }
    const pins = new Map();
    for (const img of board.querySelectorAll(media)) {
        const rect = img.getBoundingClientRect();
        if (rect.width < 58 || rect.height < 32 || (!detail && rect.top >= boundary) || !visible(img) ||
            img.closest(exclude + ', ' + related + ', ' + ad)) continue;
        const card = img.closest(cardSelector);
        const tile = img.closest('[data-grid-item="true"]') || card;
        if (tile && tile.querySelector(ad)) continue;
        const anchor = img.closest('a[href]');
        const direct = linkID(anchor);
        const marked = img.closest('[data-pin-id]')?.getAttribute('data-pin-id');
        const id = direct || (/^\d{1,30}$/.test(marked) ? marked : null) ||
            linkID(card?.querySelector('a[href*="/pin/"]')) || linkID(tile?.querySelector('a[href*="/pin/"]'));
        const primary = detail && img.closest(closeup);
        if (detail) {
            if (id && id !== detail) continue;
            if (!primary && !id && (rect.top >= boundary || img.closest(grid) || rect.width < 150 || rect.height < 70)) continue;
        } else if (!id) {
            const button = img.closest('button, [role="button"]');
            const namedPin = /^(?:pin|핀)$/i.test(button?.getAttribute('aria-label') || '');
            if (anchor || rect.width < 90 || (!namedPin && !img.closest('[data-test-id="pin"], [data-test-id="pinWrapper"]'))) continue;
        }
        const images = sources(img);
        if (!images.length) continue;
        const pin = detail || id || imageKey(images[0]);
        const score = (primary ? 1e9 : direct ? 1e8 : 0) + rect.width * rect.height;
        if (pins.has(pin) && pins.get(pin).score >= score) continue;
        const item = {
            id: pin, title: clean(img.alt || img.title || anchor?.getAttribute('aria-label') || card?.querySelector('[data-test-id="pin-title"]')?.textContent),
            url: (detail || id) ? location.origin + '/pin/' + pin + '/' : route, images,
            width: Math.round(img.naturalWidth || img.videoWidth || rect.width),
            height: Math.round(img.naturalHeight || img.videoHeight || rect.height),
            x: Math.round(rect.left - origin.left + root.scrollLeft),
            y: Math.round(rect.top - origin.top + top)
        };
        pins.set(pin, {score, item});
    }
    out.items = Array.from(pins.values(), p => p.item).sort((a, b) => a.y - b.y || a.x - b.x);
    if (detail) return out;
    out.atEnd = top + viewport >= root.scrollHeight - 4 || boundary <= origin.top + viewport + 4;
    if (command === 'next' && !out.atEnd) {
        move(root, top + Math.max(60, Math.floor(viewport * 0.68)));
        if (Math.abs(root.scrollTop - top) < 1) out.atEnd = true;
    }
    return out;
})
;
