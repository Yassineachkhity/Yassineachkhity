import { mkdirSync, writeFileSync } from 'node:fs';

async function readProfile(login) {
  const query = `query ($login: String!, $cursor: String) {
    user(login: $login) {
      contributionsCollection {
        contributionCalendar { weeks { contributionDays { date contributionCount } } }
      }
      repositories(first: 100, after: $cursor, privacy: PUBLIC, ownerAffiliations: [OWNER]) {
        nodes { isFork stargazerCount primaryLanguage { name } }
        pageInfo { hasNextPage endCursor }
      }
      followers { totalCount }
      pullRequests { totalCount }
      issues { totalCount }
    }
  }`;

  const repos = [];
  let user, cursor = null;
  do {
    const response = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.GH_TOKEN}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables: { login, cursor } }),
    });
    if (!response.ok) throw new Error(`GitHub responded with HTTP ${response.status}`);
    const { data, errors } = await response.json();
    if (errors) throw new Error(errors.map(e => e.message).join(', '));
    user = data.user;
    repos.push(...user.repositories.nodes);
    const { hasNextPage, endCursor } = user.repositories.pageInfo;
    cursor = hasNextPage ? endCursor : null;
  } while (cursor);

  const today = new Date().toISOString().slice(0, 10);
  const days = user.contributionsCollection.contributionCalendar.weeks
    .flatMap(week => week.contributionDays)
    .filter(day => day.date <= today)
    .slice(-31);
  if (days.length !== 31) throw new Error('Incomplete contribution calendar');

  const originals = repos.filter(repo => !repo.isFork);
  const stars = originals.reduce((total, repo) => total + repo.stargazerCount, 0);
  const languages = new Set(originals.map(repo => repo.primaryLanguage?.name).filter(Boolean));
  return { days, repos: repos.length, stars, languages: languages.size,
    followers: user.followers.totalCount, pulls: user.pullRequests.totalCount,
    issues: user.issues.totalCount };
}

function svg(height, title, content) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="${height}" viewBox="0 0 900 ${height}"
  font-family="Segoe UI,Arial,sans-serif" font-size="15" fill="#DCD6ED" role="img">
  <title>${title}</title>
  ${content}
</svg>\n`;
}

function activityGraph(days) {
  const counts = days.map(day => day.contributionCount);
  const total = counts.reduce((sum, n) => sum + n, 0);
  const step = Math.max(1, Math.ceil(Math.max(...counts) / 4));
  const dateLabel = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const points = counts.map((n, i) => [56 + i * 27, Math.round(220 - 36 * n / step)]);
  const grid = [0, 1, 2, 3, 4].map(i => `
    <g transform="translate(0 ${220 - i * 36})">
      <path d="M56 0H866" stroke="#3C3250" stroke-dasharray="4 5"/>
      <text x="38" y="5" text-anchor="end">${step * i}</text>
    </g>`).join('');
  const dates = points.map(([x], i) => i % 5 === 0
    ? `<text x="${x}" y="251" text-anchor="middle">${dateLabel.format(new Date(days[i].date))}</text>`
    : '').join('');
  const line = 'M' + points.join(' L');
  const dots = points.map(([x, y], i) => `
    <circle cx="${x}" cy="${y}" r="${counts[i] ? 4.5 : 2.5}" fill="${counts[i] ? '#E9DAFF' : '#BD93F9'}">
      <title>${days[i].date} · ${counts[i]}</title>
    </circle>`).join('');
  const summary = `${total} contribution${total === 1 ? '' : 's'} in ${days.length} days`;
  return svg(274, summary, `
  <defs>
    <linearGradient id="area" x2="0" y2="1">
      <stop stop-color="#A879EF" stop-opacity=".62"/>
      <stop offset="1" stop-color="#8C53DE" stop-opacity=".05"/>
    </linearGradient>
  </defs>
  <rect width="900" height="274" fill="#191725" rx="14"/>
  <path d="M26 36h7l5-11 7 20 5-9h7" stroke="#BD93F9" stroke-width="2.6" stroke-linejoin="round" fill="none"/>
  <text x="69" y="42" font-weight="700" font-size="22" fill="#BD93F9">Contribution activity</text>
  <text x="867" y="41" text-anchor="end" font-size="17">${summary}</text>
  <g fill="#B8AECB">${grid}${dates}</g>
  <path d="${line} V220 H56 Z" fill="url(#area)"/>
  <path d="${line}" stroke="#BD93F9" stroke-width="3" stroke-linejoin="round" fill="none"/>
  ${dots}`);
}

function trophyRow(stats) {
  const trophies = [
    ['Repositories', stats.repos, 'M5 19V5q0-2 2-2h12v18H7a2 2 0 0 1 0-4h12M9 7h6M9 11h4'],
    ['Stars', stats.stars, 'M12 2l3 6.5 7 .9-5.1 5 .9 7-5.8-3.3-5.8 3.3.9-7L2 9.4l7-.9Z'],
    ['Followers', stats.followers, 'M16 21v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M5 7a4 4 0 1 0 8 0a4 4 0 1 0-8 0M19 6v6m-3-3h6'],
    ['Pull requests', stats.pulls, 'M5 8v8M5 3a2.5 2.5 0 1 0 .01 0M5 16a2.5 2.5 0 1 0 .01 0M19 16a2.5 2.5 0 1 0 .01 0M19 16V9q0-4-4-4h-3m3-3-3 3 3 3'],
    ['Issues', stats.issues, 'M12 2a10 10 0 1 0 .01 0M12 10a2 2 0 1 0 .01 0'],
    ['Languages', stats.languages, 'M7 6l-6 6 6 6M17 6l6 6-6 6M14 3l-4 18'],
  ];
  const title = trophies.map(([label, count]) => `${label}: ${count}`).join(' · ');
  const awards = trophies.map(([label, count, icon], i) => `
    <g transform="translate(${75 + i * 150} 0)">
      <rect x="-70" y="1" width="140" height="170" rx="14" fill="url(#card)" stroke="#3C3250"/>
      <path d="M-24 33h-12q0 22 21 23M24 33h12q0 22-21 23M0 68v13M-13 85h26"
        stroke="#B28AF2" stroke-width="5" stroke-linecap="round" fill="none"/>
      <path d="M-25 27H25V39Q25 65 0 71Q-25 65-25 39Z" fill="url(#cup)"/>
      <path d="M-26 27H26" stroke="#E9DAFF" stroke-width="4" stroke-linecap="round"/>
      <path d="${icon}" transform="translate(-12 34)" fill="none" stroke="#372454"
        stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
      <text y="125" font-size="29" font-weight="700" fill="#E9DAFF">${count}</text>
      <text y="151" font-weight="600" fill="#BD93F9">${label}</text>
    </g>`).join('');
  return svg(172, title, `
  <defs>
    <linearGradient id="cup" x2="1" y2=".5">
      <stop stop-color="#E9DAFF"/><stop offset=".6" stop-color="#BD93F9"/><stop offset="1" stop-color="#9466DE"/>
    </linearGradient>
    <radialGradient id="card" cy=".25" r=".64">
      <stop stop-color="#372653"/><stop offset="1" stop-color="#191725"/>
    </radialGradient>
  </defs>
  <g text-anchor="middle">${awards}</g>`);
}

const profile = await readProfile(process.env.GITHUB_REPOSITORY_OWNER);
mkdirSync('dist', { recursive: true });
writeFileSync('dist/activity.svg', activityGraph(profile.days));
writeFileSync('dist/trophies.svg', trophyRow(profile));
