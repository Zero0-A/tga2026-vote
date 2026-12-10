(() => {
  const hero = document.querySelector('.results-hero');
  const badgeText = document.querySelector('#resultsBadgeText');
  const status = document.querySelector('#resultsStatus');
  const waitBox = document.querySelector('#resultsWait');
  const retry = document.querySelector('#resultsRetry');
  const summaryEl = document.querySelector('#resultsSummary');
  const boardEl = document.querySelector('#resultsBoard');
  const tabsEl = document.querySelector('#resultsTabs');
  const toggleAllBtn = document.querySelector('#toggleAllDetails');
  const awards = document.querySelector('#resultsAwards');

  const subview = document.querySelector('#awardSubview');
  const subviewClose = document.querySelector('#subviewClose');
  const subviewCategoryEl = document.querySelector('#subviewCategory');
  const subviewCategoryEnEl = document.querySelector('#subviewCategoryEn');
  const subviewTotalEl = document.querySelector('#subviewTotal');
  const subviewBody = document.querySelector('#subviewBody');
  const subviewPrev = document.querySelector('#subviewPrev');
  const subviewNext = document.querySelector('#subviewNext');
  const subviewPrevLabel = document.querySelector('#subviewPrevLabel');
  const subviewNextLabel = document.querySelector('#subviewNextLabel');

  const mobileQuery = window.matchMedia('(max-width: 720px)');
  const isMobile = () => mobileQuery.matches;

  const fmt = new Intl.NumberFormat('zh-CN');
  const dateTime = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });

  const STUDIO_LABELS = {
    'best-performance': '饰演角色',
    'best-esports-athlete': '参赛项目',
    'best-esports-team': '赛区',
    'content-creator': '身份',
    'best-user-creation': '创作团队'
  };

  let waitTimer = null;
  let countdownTimer = null;
  let publishedData = null;
  let publishedPreview = false;
  let featuredCategory = null;
  let directoryCategories = [];
  let categoryById = new Map();
  let activeTab = 'all';
  let allExpanded = false;
  let lastTriggerEl = null;
  let catalog = new Map();

  function clearTimers() {
    clearTimeout(waitTimer);
    clearInterval(countdownTimer);
    waitTimer = null;
    countdownTimer = null;
  }

  function element(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null && text !== '') node.textContent = text;
    return node;
  }

  function normalizeCategory(category, preview) {
    const nominees = [...(category.nominees || [])].sort((a, b) => b.votes - a.votes);
    const finalists = nominees.filter(nominee => nominee.votes === nominees[0]?.votes && nominee.votes > 0);
    return { ...category, nominees, winner: finalists.length === 1 || preview ? finalists[0] : null };
  }

  function cover(nominee, className) {
    const img = element('img', className);
    img.src = '/covers/' + encodeURIComponent(nominee.id) + '.jpg';
    img.alt = '';
    img.addEventListener('error', () => { img.hidden = true; });
    return img;
  }

  function getWinnerInfo(category) {
    const winner = category.winner;
    const nominee = catalog.get(category.id)?.nominees.find(item => item.id === winner?.id);
    const info = nominee?.details || {};
    return { winner, nominee, info };
  }

  function renderAwardLinks(info, linkClass = '') {
    const links = element('div', 'award-links');
    const sources = [...(info.links || [])];
    if (info.metacritic && !info.score?.source) sources.push({ label: 'Metacritic', url: info.metacritic });
    if (/^BV[a-z0-9]+$/i.test(info.video?.bvid || '')) {
      sources.push({ label: 'B 站介绍视频', url: 'https://www.bilibili.com/video/' + info.video.bvid + '/' });
    }
    const seen = new Set();
    for (const { label, url } of sources) {
      if (!label || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
      seen.add(url);
      const link = element('a', linkClass, label);
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const icon = element('img', 'ui-icon');
      icon.src = '/icons/external-link.svg';
      icon.alt = '';
      icon.width = 13;
      icon.height = 13;
      link.append(icon);
      links.append(link);
    }
    return links;
  }

  function renderScoreBadge(info) {
    if (info.score) {
      const score = info.score;
      const badge = element('a', 'award-score');
      badge.href = score.source;
      badge.target = '_blank';
      badge.rel = 'noopener noreferrer';
      const value = element('strong', 'award-score-value', String(score.value));
      value.dataset.rating = score.value >= 75 ? 'positive' : score.value >= 50 ? 'mixed' : 'negative';
      const emblem = element('img');
      emblem.src = '/icons/metacritic.svg';
      emblem.alt = '';
      const source = element('span', 'award-score-source');
      source.append(
        emblem,
        'Metacritic',
        element('small', '', [
          score.platform,
          score.criticReviewCount ? fmt.format(score.criticReviewCount) + ' 篇评测' : ''
        ].filter(Boolean).join(' · '))
      );
      badge.append(value, source);
      return badge;
    }
    if (info.metacriticPending) {
      return element('span', 'award-studio', 'Metacritic 暂无媒体分');
    }
    return null;
  }

  /* ==================== PC 端：保持原始完整排版 ==================== */
  function renderDesktopAwardCard(category) {
    const featured = category.id === 'goty';
    const article = element('article', 'award-entry');
    article.dataset.award = category.id;
    article.dataset.group = category.tab;
    const masthead = element('header', 'award-masthead');
    const englishCategory = element('p', 'award-category-en', category.en);
    englishCategory.lang = 'en';
    const categoryLabel = element(featured ? 'p' : 'h3', 'award-category', category.cn);
    if (featured) categoryLabel.id = 'resultsAwardLabel';
    masthead.append(categoryLabel, englishCategory);
    const details = element('details', 'winner-details');
    details.open = allExpanded;
    const { winner, nominee, info } = getWinnerInfo(category);
    const feature = element('div', 'award-feature');
    const heading = element('header', 'award-heading');
    const name = element(featured ? 'h1' : 'p', 'award-name', winner?.name || (category.total ? '获选者待确认' : '暂无有效票'));
    if (featured) name.id = 'resultsTitle';
    heading.append(name);
    if (winner?.en && winner.en !== winner.name) heading.append(element('p', 'award-original', winner.en));
    feature.append(masthead, heading);
    if (winner) {
      const art = element('div', 'award-art');
      const poster = cover(winner, 'award-thumb');
      poster.alt = winner.name + '配图';
      const wideCover = winner.id === 'gta6';
      poster.width = wideCover ? 1440 : 1080;
      poster.height = wideCover ? 810 : 1080;
      if (wideCover) feature.classList.add('has-wide-cover');
      if (category.id !== 'goty') {
        poster.loading = 'lazy';
        poster.addEventListener('load', () => {
          art.style.setProperty('--cover-image', 'url("' + poster.currentSrc + '")');
        }, { once: true });
      }
      art.append(poster);
      feature.append(art);
    }
    const caption = element('div', 'award-caption');
    const studio = info.studio || nominee?.sub;
    const credits = element('div', 'award-credits');
    if (studio) {
      const credit = element('p', 'award-studio');
      credit.append(element('span', 'award-section-label', STUDIO_LABELS[category.id] || '制作公司'), studio);
      credits.append(credit);
    }
    if (winner) {
      const tally = element('div', 'award-tally');
      if (featured) tally.id = 'resultsStatus';
      tally.append(
        element('span', 'award-section-label', '社团得票'),
        element('strong', 'award-tally-value', fmt.format(winner.votes)),
        element('span', 'award-tally-unit', '票'),
        element('span', 'award-tally-share', '占本奖项 ' + fmt.format(winner.pct) + '%')
      );
      heading.append(tally);
      const scoreBadge = renderScoreBadge(info);
      if (scoreBadge) credits.append(scoreBadge);
    }
    if (credits.childElementCount) caption.append(credits);
    const intro = info.officialIntro || info.storeIntro || nominee?.intro;
    if (intro) {
      const description = element('div', 'award-description');
      description.append(element('h4', 'award-section-label', '简介'), element('p', 'award-intro', intro));
      caption.append(description);
    }
    if (info.criticQuote?.text) {
      const critic = info.criticQuote;
      const media = element('figure', 'award-media');
      const quote = element('blockquote', 'award-quote');
      quote.cite = critic.source;
      quote.append(element('q', '', critic.translationZh || critic.text));
      if (critic.translationZh) {
        const original = element('q', 'award-quote-original', critic.text);
        original.lang = critic.lang || 'en';
        quote.append(original);
      }
      const attribution = element('a', 'award-quote-source', critic.outlet);
      attribution.href = critic.source;
      attribution.target = '_blank';
      attribution.rel = 'noopener noreferrer';
      const byline = element('figcaption', 'award-quote-byline');
      byline.append(element('span', 'award-section-label', '媒体短评'), attribution);
      media.append(quote, byline);
      caption.append(media);
    }
    const links = renderAwardLinks(info);
    if (links.childElementCount) caption.append(links);
    feature.append(caption);
    const summary = element('summary', 'award-line', '查看各候选得票');
    const caret = element('img', 'award-caret');
    caret.src = '/icons/chevron-right.svg';
    caret.alt = '';
    summary.append(caret);
    const breakdown = element('ul', 'award-breakdown');
    for (const item of category.nominees) {
      const row = element('li');
      row.append(
        element('span', item.id === winner?.id ? 'is-winner' : '', item.name),
        element('span', '', fmt.format(item.votes) + ' 票 · ' + fmt.format(item.pct) + '%')
      );
      breakdown.append(row);
    }
    details.append(summary, breakdown);
    caption.append(details);
    article.append(feature);
    return article;
  }

  /* ==================== 移动端：精简首屏 + 三列网格 + 子界面 ==================== */
  function renderMobileGoty(category) {
    const { winner, nominee, info } = getWinnerInfo(category);
    const article = element('article', 'award-entry award-goty-card');
    article.dataset.award = category.id;
    article.dataset.group = category.tab;

    const feature = element('div', 'award-feature');

    const masthead = element('header', 'award-masthead');
    const categoryLabel = element('p', 'award-category', category.cn);
    categoryLabel.id = 'resultsAwardLabel';
    const englishCategory = element('p', 'award-category-en', category.en);
    englishCategory.lang = 'en';
    masthead.append(categoryLabel, englishCategory);

    const heading = element('header', 'award-heading');
    const name = element('h1', 'award-name', winner?.name || (category.total ? '获选者待确认' : '暂无有效票'));
    name.id = 'resultsTitle';
    heading.append(name);
    if (winner?.en && winner.en !== winner.name) {
      heading.append(element('p', 'award-original', winner.en));
    }
    if (winner) {
      const tally = element('div', 'award-tally');
      tally.id = 'resultsStatus';
      tally.append(
        element('span', 'award-section-label', '社团得票'),
        element('strong', 'award-tally-value', fmt.format(winner.votes)),
        element('span', 'award-tally-unit', '票'),
        element('span', 'award-tally-share', '占本奖项 ' + fmt.format(winner.pct) + '%')
      );
      heading.append(tally);
    }
    feature.append(masthead, heading);

    if (winner) {
      const artBtn = element('button', 'award-art award-art-trigger');
      artBtn.type = 'button';
      artBtn.setAttribute('aria-label', `点击封面查看「${category.cn}」简介、外链与得票明细`);
      const poster = cover(winner, 'award-thumb');
      poster.alt = winner.name + '配图';
      const wideCover = winner.id === 'gta6';
      poster.width = wideCover ? 1440 : 1080;
      poster.height = wideCover ? 810 : 1080;
      if (wideCover) feature.classList.add('has-wide-cover');
      artBtn.append(poster);
      artBtn.addEventListener('click', () => openAwardSubview(category.id, { trigger: artBtn }));
      feature.append(artBtn);
    }

    const caption = element('div', 'award-caption award-goty-summary');
    const studio = info.studio || nominee?.sub;
    const metaRow = element('div', 'award-goty-meta');
    if (studio) {
      const credit = element('p', 'award-studio');
      credit.append(element('span', 'award-section-label', STUDIO_LABELS[category.id] || '制作公司'), studio);
      metaRow.append(credit);
    }
    if (winner && info.score) {
      const miniScore = element('div', 'award-mini-score');
      const val = element('strong', 'award-mini-score-val', String(info.score.value));
      val.dataset.rating = info.score.value >= 75 ? 'positive' : info.score.value >= 50 ? 'mixed' : 'negative';
      miniScore.append(val, element('span', '', 'Metacritic'));
      metaRow.append(miniScore);
    }
    if (metaRow.childElementCount) {
      caption.append(metaRow);
      feature.append(caption);
    }
    article.append(feature);
    return article;
  }

  function renderMobileTile(category) {
    const { winner } = getWinnerInfo(category);
    const article = element('article', 'award-tile');
    article.dataset.award = category.id;
    article.dataset.group = category.tab;

    const btn = element('button', 'award-tile-btn');
    btn.type = 'button';
    btn.setAttribute('aria-label', `${category.cn}：${winner?.name || '暂无有效票'}，点击查看详情`);

    const media = element('div', 'award-tile-media');
    if (winner) {
      const poster = cover(winner, 'award-tile-thumb');
      poster.alt = winner.name + '配图';
      poster.loading = 'lazy';
      media.append(poster);
    } else {
      media.classList.add('is-empty');
      media.append(element('span', 'award-tile-empty', '待揭晓'));
    }

    const body = element('div', 'award-tile-body');
    const catWrap = element('div', 'award-tile-head');
    catWrap.append(element('h3', 'award-tile-category', category.cn));

    const winnerName = element('p', 'award-tile-name', winner?.name || (category.total ? '获选者待确认' : '暂无有效票'));
    body.append(catWrap, winnerName);

    const foot = element('div', 'award-tile-foot');
    if (winner) {
      const stats = element('div', 'award-tile-stats');
      stats.append(
        element('strong', 'award-tile-votes', fmt.format(winner.votes) + ' 票'),
        element('span', 'award-tile-pct', fmt.format(winner.pct) + '%')
      );
      const track = element('div', 'award-tile-bar');
      const fill = element('div', 'award-tile-bar-fill');
      fill.style.width = Math.max(4, Math.min(100, Number(winner.pct) || 0)) + '%';
      track.append(fill);
      foot.append(stats, track);
    } else {
      foot.append(element('span', 'award-tile-empty-tally', '暂无有效票'));
    }

    body.append(foot);
    btn.append(media, body);
    btn.addEventListener('click', () => openAwardSubview(category.id, { trigger: btn }));
    article.append(btn);
    return article;
  }

  function getNavOrder() {
    const filtered = directoryCategories.filter(
      category => activeTab === 'all' || category.tab === activeTab
    );
    return featuredCategory ? [featuredCategory, ...filtered] : filtered;
  }

  function renderAwardSubview(category) {
    const { winner, nominee, info } = getWinnerInfo(category);
    subviewCategoryEnEl.textContent = category.en;
    subviewCategoryEl.textContent = category.cn;
    subviewTotalEl.textContent = fmt.format(category.total || 0) + ' 票';

    const content = element('div', 'subview-content');
    const heroBlock = element('div', 'subview-hero');
    if (winner) {
      const art = element('div', 'subview-art');
      const poster = cover(winner, 'subview-poster');
      poster.alt = winner.name + '配图';
      const wideCover = winner.id === 'gta6';
      poster.width = wideCover ? 1440 : 1080;
      poster.height = wideCover ? 810 : 1080;
      if (wideCover) heroBlock.classList.add('has-wide-cover');
      art.append(poster);
      heroBlock.append(art);
    }

    const meta = element('div', 'subview-meta');
    const winTag = element('p', 'subview-winner-tag', category.id === 'goty' ? '年度最佳游戏获选作品' : '本奖项获选作品');
    const winName = element('h3', 'subview-winner-name', winner?.name || (category.total ? '获选者待确认' : '暂无有效票'));
    meta.append(winTag, winName);
    if (winner?.en && winner.en !== winner.name) {
      meta.append(element('p', 'award-original', winner.en));
    }
    if (winner) {
      const tally = element('div', 'award-tally');
      tally.append(
        element('span', 'award-section-label', '社团得票'),
        element('strong', 'award-tally-value', fmt.format(winner.votes)),
        element('span', 'award-tally-unit', '票'),
        element('span', 'award-tally-share', '占本奖项 ' + fmt.format(winner.pct) + '%')
      );
      meta.append(tally);
    }

    const credits = element('div', 'award-credits');
    const studio = info.studio || nominee?.sub;
    if (studio) {
      const credit = element('p', 'award-studio');
      credit.append(element('span', 'award-section-label', STUDIO_LABELS[category.id] || '制作公司'), studio);
      credits.append(credit);
    }
    if (winner) {
      const scoreBadge = renderScoreBadge(info);
      if (scoreBadge) credits.append(scoreBadge);
    }
    if (credits.childElementCount) meta.append(credits);

    heroBlock.append(meta);
    content.append(heroBlock);

    const intro = info.officialIntro || info.storeIntro || nominee?.intro;
    if (intro) {
      const section = element('section', 'subview-section');
      section.append(element('h4', 'subview-section-title', '作品简介'), element('p', 'award-intro', intro));
      content.append(section);
    }

    if (info.criticQuote?.text) {
      const critic = info.criticQuote;
      const section = element('section', 'subview-section');
      section.append(element('h4', 'subview-section-title', '媒体短评'));
      const media = element('figure', 'award-media');
      const quote = element('blockquote', 'award-quote');
      quote.cite = critic.source;
      quote.append(element('q', '', critic.translationZh || critic.text));
      if (critic.translationZh) {
        const original = element('q', 'award-quote-original', critic.text);
        original.lang = critic.lang || 'en';
        quote.append(original);
      }
      const attribution = element('a', 'award-quote-source', critic.outlet);
      attribution.href = critic.source;
      attribution.target = '_blank';
      attribution.rel = 'noopener noreferrer';
      const byline = element('figcaption', 'award-quote-byline');
      byline.append(element('span', 'award-section-label', '来源'), attribution);
      media.append(quote, byline);
      section.append(media);
      content.append(section);
    }

    const links = renderAwardLinks(info, 'award-link-pill');
    if (links.childElementCount) {
      const section = element('section', 'subview-section');
      section.append(element('h4', 'subview-section-title', '相关链接'), links);
      content.append(section);
    }

    const tallySection = element('section', 'subview-section');
    tallySection.append(element('h4', 'subview-section-title', '各候选得票明细'));
    const breakdown = element('ul', 'award-breakdown subview-breakdown');
    for (const item of category.nominees) {
      const isWin = item.id === winner?.id;
      const row = element('li', isWin ? 'is-winner-row' : '');
      const top = element('div', 'breakdown-row-head');
      top.append(
        element('span', isWin ? 'is-winner' : '', item.name),
        element('span', 'breakdown-row-num', fmt.format(item.votes) + ' 票 · ' + fmt.format(item.pct) + '%')
      );
      const track = element('div', 'breakdown-bar-track');
      const fill = element('div', 'breakdown-bar-fill' + (isWin ? ' is-winner' : ''));
      fill.style.width = Math.max(0, Math.min(100, Number(item.pct) || 0)) + '%';
      track.append(fill);
      row.append(top, track);
      breakdown.append(row);
    }
    tallySection.append(breakdown);
    content.append(tallySection);

    subviewBody.replaceChildren(content);
    subviewBody.scrollTop = 0;

    const order = getNavOrder();
    const idx = order.findIndex(item => item.id === category.id);
    const prev = idx > 0 ? order[idx - 1] : null;
    const next = idx >= 0 && idx < order.length - 1 ? order[idx + 1] : null;

    subviewPrev.disabled = !prev;
    subviewPrev.dataset.target = prev ? prev.id : '';
    subviewPrevLabel.textContent = prev ? prev.cn : '已是第一个';

    subviewNext.disabled = !next;
    subviewNext.dataset.target = next ? next.id : '';
    subviewNextLabel.textContent = next ? next.cn : '已是最后一个';
  }

  function syncUrlHash(awardId, replace = false) {
    const base = window.location.pathname + window.location.search;
    const targetUrl = awardId ? `${base}#award=${encodeURIComponent(awardId)}` : base;
    if (window.location.pathname + window.location.search + window.location.hash === targetUrl) return;
    if (replace) {
      history.replaceState({ awardId: awardId || null }, '', targetUrl);
    } else {
      history.pushState({ awardId: awardId || null }, '', targetUrl);
    }
  }

  function openAwardSubview(categoryId, { trigger = null, syncHash = true, replaceHash = false } = {}) {
    if (!isMobile()) return;
    const category = categoryById.get(categoryId);
    if (!category) return;
    if (trigger) lastTriggerEl = trigger;
    const alreadyOpen = subview.open;
    renderAwardSubview(category);
    if (!alreadyOpen) subview.showModal();
    if (syncHash) syncUrlHash(categoryId, alreadyOpen || replaceHash);
    subviewClose.focus({ preventScroll: true });
  }

  function closeAwardSubview({ syncHash = true } = {}) {
    if (!subview.open) return;
    subview.close();
    if (syncHash && window.location.hash.startsWith('#award=')) {
      syncUrlHash(null, false);
    }
    if (lastTriggerEl && document.contains(lastTriggerEl)) {
      lastTriggerEl.focus({ preventScroll: true });
    }
  }

  function readAwardIdFromHash() {
    const match = /^#award=([^&]+)$/.exec(window.location.hash || '');
    if (!match) return null;
    try { return decodeURIComponent(match[1]); } catch { return null; }
  }

  subviewClose.addEventListener('click', () => closeAwardSubview());
  subview.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeAwardSubview();
  });
  subview.addEventListener('click', (event) => {
    if (event.target === subview) closeAwardSubview();
  });
  subviewPrev.addEventListener('click', () => {
    if (subviewPrev.dataset.target) openAwardSubview(subviewPrev.dataset.target, { replaceHash: true });
  });
  subviewNext.addEventListener('click', () => {
    if (subviewNext.dataset.target) openAwardSubview(subviewNext.dataset.target, { replaceHash: true });
  });
  subview.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowLeft' && subviewPrev.dataset.target) {
      event.preventDefault();
      openAwardSubview(subviewPrev.dataset.target, { replaceHash: true });
    } else if (event.key === 'ArrowRight' && subviewNext.dataset.target) {
      event.preventDefault();
      openAwardSubview(subviewNext.dataset.target, { replaceHash: true });
    }
  });

  window.addEventListener('popstate', () => {
    const targetId = readAwardIdFromHash();
    if (isMobile() && targetId && categoryById.has(targetId)) {
      openAwardSubview(targetId, { syncHash: false });
    } else if (subview.open) {
      closeAwardSubview({ syncHash: false });
    }
  });

  function renderFeatured() {
    if (!featuredCategory) return;
    const stage = hero.querySelector('.results-hero-stage');
    stage.classList.add('is-revealed');
    const card = isMobile() ? renderMobileGoty(featuredCategory) : renderDesktopAwardCard(featuredCategory);
    stage.replaceChildren(stage.querySelector('.results-eyebrow'), card);
  }

  function renderGrid() {
    const filtered = directoryCategories.filter(
      category => activeTab === 'all' || category.tab === activeTab
    );
    const renderer = isMobile() ? renderMobileTile : renderDesktopAwardCard;
    awards.replaceChildren(...filtered.map(renderer));
  }

  mobileQuery.addEventListener('change', () => {
    if (!publishedData) return;
    if (!isMobile() && subview.open) closeAwardSubview({ syncHash: false });
    renderFeatured();
    renderGrid();
  });

  function updateTabCounts(categories) {
    const counts = { all: categories.length, game: 0, production: 0, esports: 0 };
    for (const category of categories) {
      if (category.tab in counts) counts[category.tab]++;
    }
    document.querySelector('#tabCountAll').textContent = counts.all;
    document.querySelector('#tabCountGame').textContent = counts.game;
    document.querySelector('#tabCountProduction').textContent = counts.production;
    document.querySelector('#tabCountEsports').textContent = counts.esports;
  }

  function selectTab(btn) {
    activeTab = btn.dataset.tab;
    tabsEl.querySelectorAll('.tab').forEach((tab) => {
      const active = tab === btn;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    });
    renderGrid();
  }

  tabsEl.addEventListener('click', (event) => {
    const btn = event.target.closest('.tab');
    if (btn) selectTab(btn);
  });

  tabsEl.addEventListener('keydown', (event) => {
    const keys = ['Home', 'End', 'ArrowLeft', 'ArrowRight'];
    if (!keys.includes(event.key)) return;
    const tabs = [...tabsEl.querySelectorAll('.tab')];
    const index = tabs.indexOf(event.target);
    if (index < 0) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? tabs.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    selectTab(tabs[next]);
    tabs[next].focus();
  });

  toggleAllBtn.addEventListener('click', () => {
    allExpanded = !allExpanded;
    toggleAllBtn.setAttribute('aria-pressed', String(allExpanded));
    toggleAllBtn.textContent = allExpanded ? '收起全部得票明细' : '展开全部得票明细';
    for (const details of awards.querySelectorAll('.winner-details')) {
      details.open = allExpanded;
    }
  });

  function startCountdownToReveal(availableAt, serverNow) {
    const offset = Number.isFinite(serverNow) ? serverNow - Date.now() : 0;
    const elD = document.querySelector('#rcdD');
    const elH = document.querySelector('#rcdH');
    const elM = document.querySelector('#rcdM');
    const elS = document.querySelector('#rcdS');

    const renderTick = () => {
      const remaining = Math.max(0, availableAt - (Date.now() + offset));
      const d = Math.floor(remaining / 86400000);
      const h = Math.floor((remaining % 86400000) / 3600000);
      const m = Math.floor((remaining % 3600000) / 60000);
      const s = Math.floor((remaining % 60000) / 1000);
      elD.textContent = String(d).padStart(2, '0');
      elH.textContent = String(h).padStart(2, '0');
      elM.textContent = String(m).padStart(2, '0');
      elS.textContent = String(s).padStart(2, '0');
      if (remaining <= 0) {
        clearTimers();
        loadResults();
      }
    };

    hero.classList.add('is-waiting');
    waitBox.hidden = false;
    renderTick();
    countdownTimer = setInterval(renderTick, 1000);
    const delay = Math.min(Math.max(250, availableAt - (Date.now() + offset) + 300), 2147483647);
    waitTimer = setTimeout(loadResults, delay);
  }

  function renderPublished(results, preview) {
    clearTimers();
    hero.classList.remove('is-waiting');
    waitBox.hidden = true;
    retry.hidden = true;

    publishedData = results;
    publishedPreview = preview;

    const normalized = {
      ...results,
      categories: (results.categories || []).map(category => normalizeCategory(category, preview))
    };
    const publishedLabel = dateTime.format(normalized.publishedAt);
    badgeText.textContent = preview ? '测试预览 · 模拟票数' : '结果已揭晓';

    categoryById = new Map(normalized.categories.map(category => [category.id, category]));
    featuredCategory = normalized.categories.find(category => category.id === 'goty') || null;

    if (featuredCategory) {
      renderFeatured();
    } else {
      status.textContent = '各奖项的最终得票见下方名录。';
    }

    document.querySelector('#resultsVotes').textContent = fmt.format(normalized.totalVotes);
    document.querySelector('#resultsVoters').textContent = fmt.format(normalized.voters);
    document.querySelector('#resultsAwardCount').textContent = fmt.format(normalized.categories.length);
    document.querySelector('#resultsPublishedAt').textContent = publishedLabel;
    summaryEl.hidden = false;

    directoryCategories = normalized.categories
      .filter(category => category !== featuredCategory)
      .sort((a, b) => b.total - a.total);
    updateTabCounts(directoryCategories);
    boardEl.hidden = false;
    renderGrid();

    if (isMobile()) {
      const hashAwardId = readAwardIdFromHash();
      if (hashAwardId && categoryById.has(hashAwardId)) {
        openAwardSubview(hashAwardId, { syncHash: false });
      }
    }
  }

  async function loadResults() {
    clearTimers();
    retry.hidden = true;
    try {
      const response = await fetch('/api/results');
      const payload = await response.json().catch(() => null);
      if (response.status === 403 && payload && Number.isFinite(payload.availableAt)) {
        const deadlineLabel = dateTime.format(payload.availableAt);
        badgeText.textContent = '待揭晓 · ' + deadlineLabel;
        status.textContent = `投票进行中，将于 ${deadlineLabel}（北京时间）截止并按票数自动揭晓全部 30 个奖项获选名单。`;
        summaryEl.hidden = true;
        boardEl.hidden = true;
        startCountdownToReveal(payload.availableAt, payload.serverNow);
        return;
      }
      if (!response.ok || !payload) throw new Error('Results unavailable');
      const results = payload.results;
      if (!results) {
        badgeText.textContent = '正在统计最终票数';
        status.textContent = '投票已截止，正在汇总最终票数，请稍候…';
        waitTimer = setTimeout(loadResults, 10000);
        return;
      }
      if (!catalog.size) {
        try {
          const metadata = await fetch('/api/state', { signal: AbortSignal.timeout(5000) });
          if (metadata.ok) {
            const { categories } = await metadata.json();
            catalog = new Map(categories.map(category => [category.id, category]));
          }
        } catch {
          // 资料暂不可用时仍展示已揭晓的票数和获选者。
        }
      }
      renderPublished(results, payload.preview);
    } catch {
      badgeText.textContent = '加载失败';
      status.textContent = '暂时无法加载票选结果，请点击下方按钮重试。';
      waitBox.hidden = true;
      retry.hidden = false;
    }
  }

  retry.addEventListener('click', loadResults);
  loadResults();
})();
