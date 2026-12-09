(() => {
  const hero = document.querySelector('.results-hero');
  const badgeText = document.querySelector('#resultsBadgeText');
  const status = document.querySelector('#resultsStatus');
  const waitBox = document.querySelector('#resultsWait');
  const retry = document.querySelector('#resultsRetry');
  const summaryEl = document.querySelector('#resultsSummary');
  const gotySpotlight = document.querySelector('#gotySpotlight');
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

  const TAB_LABELS = {
    game: '游戏类',
    production: '制作类',
    esports: '电竞类'
  };

  const CLOUD_CONFIG = {
    endpoint: 'https://tga2026-vote.app.workbuddy.host',
    oauthRelayBaseUrl: 'https://www.workbuddy.cn/v2/as/genie-baas/oauth',
    publishableKey: 'wbpk_RAfiDZV87lfCVLYCIsVx2i_koKqsmoDnjqi8P9mcDNluoNgES5IO3Yc'
  };

  let waitTimer = null;
  let countdownTimer = null;
  let currentResults = null;
  let activeTab = 'all';
  let allExpanded = false;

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

  function createCloudClient() {
    try {
      return window.WorkBuddyCloud?.createWorkBuddyCloud
        ? window.WorkBuddyCloud.createWorkBuddyCloud(CLOUD_CONFIG)
        : null;
    } catch {
      return null;
    }
  }

  async function loadCloudFallback(publishedAt) {
    const cloud = createCloudClient();
    if (!cloud) return null;
    const [stateRes, cloudRes] = await Promise.all([
      fetch('/api/state'),
      cloud.database.rpc('vote_summary')
    ]);
    if (!stateRes.ok || cloudRes.error) return null;
    const state = await stateRes.json();
    const summary = Array.isArray(cloudRes.data) ? cloudRes.data[0] : cloudRes.data;
    if (!summary || !summary.tallies) return null;

    const categories = state.categories.map((category) => {
      const tally = summary.tallies[category.id] || {};
      const counts = category.nominees.map((nominee) => ({
        id: nominee.id,
        name: nominee.name,
        en: nominee.en,
        votes: Math.max(0, Number(tally[nominee.id] || 0))
      }));
      const total = counts.reduce((sum, item) => sum + item.votes, 0);
      const nominees = counts
        .map((item) => ({
          ...item,
          pct: total ? Math.round((item.votes / total) * 1000) / 10 : 0
        }))
        .sort((a, b) => b.votes - a.votes);
      return {
        id: category.id,
        en: category.en,
        cn: category.cn,
        tab: category.tab,
        total,
        nominees
      };
    });

    return {
      publishedAt: publishedAt || Date.now(),
      totalVotes: Number(summary.totalVotes || 0),
      voters: Number(summary.voters || 0),
      categories
    };
  }

  function normalizeCategory(category) {
    const nominees = [...(category.nominees || [])]
      .map((nominee) => ({
        ...nominee,
        votes: Number(nominee.votes || 0),
        pct: Number(nominee.pct || 0)
      }))
      .sort((a, b) => b.votes - a.votes);
    const total = Number(category.total ?? nominees.reduce((sum, n) => sum + n.votes, 0));
    const best = nominees.length ? nominees[0].votes : 0;
    const winners = best > 0 ? nominees.filter((n) => n.votes === best) : [];
    return {
      ...category,
      total,
      best,
      winners,
      nominees
    };
  }

  function buildBarList(nominees, best, className) {
    const list = element('ul', className);
    let rank = 0;
    let prevVotes = null;
    nominees.forEach((nominee, idx) => {
      if (nominee.votes !== prevVotes) {
        rank = idx + 1;
        prevVotes = nominee.votes;
      }
      const isTop = best > 0 && nominee.votes === best;
      const row = element('li', 'bar-row' + (isTop ? ' is-top' : ''));
      const meta = element('div', 'bar-meta');
      const nameWrap = element('span', 'bar-name');
      nameWrap.append(
        element('span', 'bar-rank', '#' + rank),
        document.createTextNode(nominee.name)
      );
      const value = element('span', 'bar-value', `${fmt.format(nominee.votes)} 票 · ${nominee.pct}%`);
      meta.append(nameWrap, value);

      const track = element('div', 'bar-track');
      const fill = element('span', 'bar-fill');
      const width = best > 0 ? Math.max(nominee.votes > 0 ? 4 : 0, (nominee.votes / best) * 100) : 0;
      fill.style.width = width.toFixed(1) + '%';
      track.append(fill);

      row.append(meta, track);
      list.append(row);
    });
    return list;
  }

  function renderGotySpotlight(goty) {
    if (!goty) {
      gotySpotlight.hidden = true;
      gotySpotlight.replaceChildren();
      return;
    }
    const lead = goty.winners[0] || goty.nominees[0];
    gotySpotlight.hidden = false;
    gotySpotlight.replaceChildren();

    if (lead?.id) {
      const backdrop = element('div', 'goty-backdrop');
      backdrop.style.backgroundImage = `url("/covers/${encodeURIComponent(lead.id)}.jpg")`;
      backdrop.setAttribute('aria-hidden', 'true');
      gotySpotlight.append(backdrop);
    }

    const inner = element('div', 'goty-inner');

    const visual = element('div', 'goty-visual' + (lead?.id === 'gta6' ? ' is-wide' : ''));
    if (lead?.id) {
      const img = document.createElement('img');
      img.src = `/covers/${encodeURIComponent(lead.id)}.jpg`;
      img.alt = lead.name + ' 封面';
      img.onerror = () => {
        img.onerror = null;
        img.src = `/covers/previews/${encodeURIComponent(lead.id)}.jpg`;
      };
      visual.append(img);
    }
    visual.append(element(
      'span',
      'goty-crown-tag',
      goty.winners.length > 1
        ? '年度最佳游戏 · 并列第一'
        : goty.winners.length === 1
          ? '年度最佳游戏 · 票选第一'
          : '年度最佳游戏'
    ));

    const copy = element('div', 'goty-copy');
    const kicker = element('p', 'goty-kicker');
    const enKicker = element('span', '', goty.en);
    enKicker.lang = 'en';
    kicker.append(element('span', '', '年度焦点奖项'), enKicker);

    const heading = element(
      'h2',
      'goty-winner-name',
      goty.winners.length ? goty.winners.map((n) => n.name).join(' / ') : '暂无得票'
    );
    heading.id = 'gotySpotlightHeading';

    copy.append(kicker, heading);
    if (goty.winners.length === 1 && goty.winners[0].en && goty.winners[0].en !== goty.winners[0].name) {
      const enSub = element('p', 'goty-winner-en', goty.winners[0].en);
      enSub.lang = 'en';
      copy.append(enSub);
    }

    const tallyRow = element('div', 'goty-tally-row');
    if (goty.winners.length) {
      tallyRow.append(
        element('strong', 'goty-tally-big', `${fmt.format(goty.best)} 票`),
        element('span', 'goty-tally-pct', `得票率 ${goty.winners[0].pct}%`),
        element('span', 'goty-tally-total', `本项累计 ${fmt.format(goty.total)} 票`)
      );
    } else {
      tallyRow.append(element('span', 'goty-tally-total', '本项暂无投票记录'));
    }
    copy.append(tallyRow, buildBarList(goty.nominees, goty.best, 'goty-bars'));

    inner.append(visual, copy);
    gotySpotlight.append(inner);
  }

  function renderAwardCard(category) {
    const hasWinner = category.winners.length > 0;
    const isTie = category.winners.length > 1;
    const article = element('article', 'winner-card' + (hasWinner ? '' : ' is-empty'));

    const banner = element('div', 'winner-banner');
    if (hasWinner && category.winners[0].id) {
      const bg = element('div', 'winner-banner-bg');
      bg.style.backgroundImage = `url("/covers/previews/${encodeURIComponent(category.winners[0].id)}.jpg")`;
      bg.setAttribute('aria-hidden', 'true');
      banner.append(bg);
    }

    const covers = element('div', 'winner-covers');
    if (hasWinner) {
      for (const winner of category.winners.slice(0, 2)) {
        const cover = element('img', 'winner-cover');
        cover.src = `/covers/previews/${encodeURIComponent(winner.id)}.jpg`;
        cover.alt = winner.name + ' 封面';
        cover.loading = 'lazy';
        cover.onerror = () => cover.remove();
        covers.append(cover);
      }
    } else {
      covers.append(element('div', 'winner-cover-placeholder', '暂无'));
    }

    const head = element('div', 'winner-head');
    const headTop = element('div', 'winner-head-top');
    const enTitle = element('p', 'winner-award-en', category.en);
    enTitle.lang = 'en';
    headTop.append(enTitle);
    if (TAB_LABELS[category.tab]) {
      headTop.append(element('span', 'winner-tab-pill', TAB_LABELS[category.tab]));
    }
    head.append(headTop, element('h3', 'winner-award-cn', category.cn));
    banner.append(covers, head);

    const main = element('div', 'winner-main');
    const titleLine = element('div', 'winner-title-line');
    titleLine.append(
      element(
        'span',
        'winner-badge' + (isTie ? ' is-tie' : hasWinner ? '' : ' is-empty'),
        !hasWinner ? '暂无得票' : isTie ? '并列第一' : '票选第一'
      ),
      element(
        'strong',
        'winner-names',
        hasWinner ? category.winners.map((w) => w.name).join(' / ') : '本项暂无投票记录'
      )
    );
    main.append(titleLine);

    if (category.winners.length === 1 && category.winners[0].en && category.winners[0].en !== category.winners[0].name) {
      const subEn = element('p', 'winner-sub-en', category.winners[0].en);
      subEn.lang = 'en';
      main.append(subEn);
    }

    if (hasWinner) {
      const share = element('div', 'winner-share');
      const numbers = element('div', 'winner-share-numbers');
      numbers.append(
        element('span', 'winner-share-primary', `${fmt.format(category.best)} 票 · ${category.winners[0].pct}%`),
        element('span', 'winner-share-total', `共 ${fmt.format(category.total)} 票`)
      );
      const track = element('div', 'winner-share-track');
      const fill = element('span', 'winner-share-fill');
      fill.style.width = Math.max(4, Math.min(100, category.winners[0].pct)).toFixed(1) + '%';
      track.append(fill);
      share.append(numbers, track);
      main.append(share);
    }

    const details = element('details', 'winner-details');
    details.open = allExpanded;
    const summary = element('summary', '', `查看全部 ${category.nominees.length} 项候选得票`);
    details.append(summary, buildBarList(category.nominees, category.best, 'winner-ballots'));

    article.append(banner, main, details);
    return article;
  }

  function renderGrid() {
    if (!currentResults) return;
    const filtered = currentResults.categories.filter(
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

  function renderPublished(results) {
    clearTimers();
    hero.classList.remove('is-waiting');
    waitBox.hidden = true;
    retry.hidden = true;

    const normalized = {
      ...results,
      categories: (results.categories || []).map(normalizeCategory)
    };
    currentResults = normalized;

    const publishedLabel = dateTime.format(normalized.publishedAt);
    badgeText.textContent = '最终结果已揭晓';
    status.textContent = `投票已于 ${publishedLabel}（北京时间）截止，以下为各奖项按得票数自动统计的最终获选名单。`;

    document.querySelector('#resultsVotes').textContent = fmt.format(normalized.totalVotes);
    document.querySelector('#resultsVoters').textContent = fmt.format(normalized.voters);
    document.querySelector('#resultsAwardCount').textContent = fmt.format(normalized.categories.length);
    document.querySelector('#resultsPublishedAt').textContent = publishedLabel;
    summaryEl.hidden = false;

    const goty = normalized.categories.find((category) => category.id === 'goty');
    renderGotySpotlight(goty);

    updateTabCounts(normalized.categories);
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
        gotySpotlight.hidden = true;
        boardEl.hidden = true;
        startCountdownToReveal(payload.availableAt, payload.serverNow);
        return;
      }
      if (!response.ok || !payload) throw new Error('Results unavailable');
      let results = payload.results;
      if (!results) {
        results = await loadCloudFallback(payload.publishedAt || payload.availableAt);
      }
      if (!results) {
        badgeText.textContent = '正在统计最终票数';
        status.textContent = '投票已截止，正在汇总最终票数，请稍候…';
        waitTimer = setTimeout(loadResults, 10000);
        return;
      }
      renderPublished(results);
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
