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

  const fmt = new Intl.NumberFormat('zh-CN');
  const dateTime = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });

  let waitTimer = null;
  let countdownTimer = null;
  let directoryCategories = [];
  let activeTab = 'all';
  let allExpanded = false;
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

  function renderAwardLinks(info) {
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
      const link = element('a', '', label);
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

  function renderAwardCard(category) {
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
    const winner = category.winner;
    const nominee = catalog.get(category.id)?.nominees.find(item => item.id === winner?.id);
    const info = nominee?.details || {};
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
    const labels = { 'best-performance': '饰演角色', 'best-esports-athlete': '参赛项目', 'best-esports-team': '赛区',
      'content-creator': '身份', 'best-user-creation': '创作团队' };
    const studio = info.studio || nominee?.sub;
    const credits = element('div', 'award-credits');
    if (studio) {
      const credit = element('p', 'award-studio');
      credit.append(element('span', 'award-section-label', labels[category.id] || '制作公司'), studio);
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
        source.append(emblem, 'Metacritic', element('small', '', [score.platform,
          score.criticReviewCount ? fmt.format(score.criticReviewCount) + ' 篇评测' : ''].filter(Boolean).join(' · ')));
        badge.append(value, source);
        credits.append(badge);
      } else if (info.metacriticPending) {
        credits.append(element('span', 'award-studio', 'Metacritic 暂无媒体分'));
      }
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
    for (const nominee of category.nominees) {
      const row = element('li');
      row.append(element('span', nominee.id === winner?.id ? 'is-winner' : '', nominee.name),
        element('span', '', fmt.format(nominee.votes) + ' 票 · ' + fmt.format(nominee.pct) + '%'));
      breakdown.append(row);
    }
    details.append(summary, breakdown);
    caption.append(details);
    article.append(feature);
    return article;
  }


  function renderGrid() {
    const filtered = directoryCategories.filter(
      (category) => activeTab === 'all' || category.tab === activeTab
    );
    awards.replaceChildren(...filtered.map(renderAwardCard));
  }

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

    const normalized = {
      ...results,
      categories: (results.categories || []).map(category => normalizeCategory(category, preview))
    };
    const publishedLabel = dateTime.format(normalized.publishedAt);
    badgeText.textContent = preview ? '测试预览 · 模拟票数' : '结果已揭晓';
    const featured = normalized.categories.find(category => category.id === 'goty');
    if (featured) {
      const stage = hero.querySelector('.results-hero-stage');
      stage.classList.add('is-revealed');
      stage.replaceChildren(stage.querySelector('.results-eyebrow'), renderAwardCard(featured));
    } else {
      status.textContent = '各奖项的最终得票见下方名录。';
    }

    document.querySelector('#resultsVotes').textContent = fmt.format(normalized.totalVotes);
    document.querySelector('#resultsVoters').textContent = fmt.format(normalized.voters);
    document.querySelector('#resultsAwardCount').textContent = fmt.format(normalized.categories.length);
    document.querySelector('#resultsPublishedAt').textContent = publishedLabel;
    summaryEl.hidden = false;

    directoryCategories = normalized.categories
      .filter(category => category !== featured)
      .sort((a, b) => b.total - a.total);
    updateTabCounts(directoryCategories);
    boardEl.hidden = false;
    renderGrid();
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
