/**
 * 记忆库 v3（@local/dsh-memory-v3）· 浏览器侧
 *
 * 不展示任何记忆内容：打开原文文件夹、整理记忆（固定时间，只显示）、一张架构图。
 * 手动整理不设按钮——直接跟 agent 说「整理」。
 */

window.__ModuleLoader__.load({
  id: '@local/dsh-memory-v3',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback } = React;

    const PANEL_ID = 'dsh-memory-v3';
    const NS = 'dshMemoryV3';

    const dictionaries = {
      zh: {
        panel: '海马体 v3',
        title: '海马体 v3',
        subtitle: '内容不在这里展示。尊重 agent 自己的记忆，所以这个记忆库没有可手动改写的文件与参数。',
        refresh: '刷新',
        loading: '读取中…',
        failed: '读取失败',
        openHint: '原文按会话存在 `sessions\\`，一个会话一个文件，文件内按轮次打锚点。',
        open: '打开原文文件夹',
        tidying: '整理记忆',
        fixedTimes: '自动整理：每天 12:30、18:30。',
        manual: '想现在整理，直接跟 agent 说「整理」，它当场做。',
        lastRun: '最近一次',
        never: '还没跑过',
        autoNote: '到点后由 agent 来落盘、体检、写判断。',
        arch: '架构',
        settingsNav: '海马体 v3',
      },
      en: {
        panel: 'Hippocampus v3',
        title: 'Hippocampus v3',
        subtitle: 'Nothing shown here. The memory belongs to the agent: this library has no files or parameters for you to edit by hand.',
        refresh: 'Refresh',
        loading: 'Loading…',
        failed: 'Failed',
        openHint: 'Originals live in `sessions\\`, one file per session, with round anchors.',
        open: 'Open originals folder',
        tidying: 'Tidy memory',
        fixedTimes: 'Auto tidy: daily at 12:30 and 18:30.',
        manual: 'To tidy now, just tell the agent "tidy".',
        lastRun: 'Last run',
        never: 'never',
        autoNote: 'At these times the agent archives, checks and writes judgments.',
        arch: 'Architecture',
        settingsNav: 'Hippocampus v3',
      },
    };

    function routePath(suffix) {
      try {
        const url = new URL(document.baseURI);
        const base = url.protocol === 'http:' || url.protocol === 'https:'
          ? url.pathname.replace(/\/+$/, '')
          : '';
        return `${base}/dsh-memory-v3${suffix || ''}`;
      } catch {
        return `/dsh-memory-v3${suffix || ''}`;
      }
    }

    async function getStatus() {
      const response = await fetch(routePath(''), { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json();
    }

    function useStatus() {
      const [state, setState] = useState({ status: 'loading', data: null, error: '' });
      const load = useCallback(async () => {
        setState((prev) => ({ ...prev, status: 'loading' }));
        try {
          const data = await getStatus();
          setState({ status: 'ready', data, error: '' });
        } catch (error) {
          setState({ status: 'error', data: null, error: String(error?.message ?? error) });
        }
      }, []);
      useEffect(() => { void load(); }, [load]);
      return [state, load];
    }

    const muted = { opacity: 0.62 };
    const card = {
      border: '1px solid rgba(127,127,127,0.18)',
      borderRadius: 10,
      padding: '14px 16px',
      marginBottom: 14,
    };
    const btn = {
      fontSize: 12.5, padding: '5px 14px', borderRadius: 6, cursor: 'pointer',
      border: '1px solid rgba(127,127,127,0.3)', background: 'transparent', color: 'inherit',
    };

    /** 海马体同款：等大格子、直角折线、path 描边、圆角拐弯。 */
    function Architecture() {
      const W = 150;
      const H = 46;
      const txt = (size, opacity) => ({ fontSize: size, fill: 'currentColor', opacity: opacity ?? 0.9 });
      const node = (col, row, label, sub) => {
        const x = 20 + col * 200;
        const y = 20 + row * 80;
        return h('g', { key: `n${col}_${row}` },
          h('rect', {
            x, y, width: W, height: H, rx: 9,
            fill: 'rgba(127,127,127,0.10)', stroke: 'rgba(127,127,127,0.26)', strokeWidth: 1,
          }),
          h('text', { x: x + 11, y: y + 19, style: txt(11.5, 0.95) }, label),
          sub ? h('text', { x: x + 11, y: y + 34, style: txt(10, 0.52) }, sub) : null);
      };
      const rounded = (pts, r = 7) => {
        const d = [`M${pts[0][0]},${pts[0][1]}`];
        for (let i = 1; i < pts.length - 1; i += 1) {
          const [px, py] = pts[i - 1];
          const [cx, cy] = pts[i];
          const [nx, ny] = pts[i + 1];
          const inLen = Math.hypot(cx - px, cy - py) || 1;
          const outLen = Math.hypot(nx - cx, ny - cy) || 1;
          const rIn = Math.min(r, inLen / 2);
          const rOut = Math.min(r, outLen / 2);
          const ax = cx + ((px - cx) / inLen) * rIn;
          const ay = cy + ((py - cy) / inLen) * rIn;
          const bx = cx + ((nx - cx) / outLen) * rOut;
          const by = cy + ((ny - cy) / outLen) * rOut;
          d.push(`L${ax},${ay}`, `Q${cx},${cy} ${bx},${by}`);
        }
        const last = pts[pts.length - 1];
        d.push(`L${last[0]},${last[1]}`);
        return d.join(' ');
      };
      const link = (pts, key) => h('path', {
        key,
        d: rounded(pts),
        fill: 'none',
        stroke: 'rgba(127,127,127,0.42)',
        strokeWidth: 1.2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        markerEnd: 'url(#mv3-head)',
      });

      return h('svg', {
        viewBox: '0 0 620 430',
        style: { width: '100%', maxWidth: 620, height: 'auto', color: 'inherit' },
        role: 'img',
        'aria-label': '记忆库 v3 架构图',
      },
        h('defs', null,
          h('marker', {
            id: 'mv3-head', viewBox: '0 0 8 8', refX: 7, refY: 4,
            markerWidth: 5.5, markerHeight: 5.5, orient: 'auto',
          }, h('path', { d: 'M0,0 L8,4 L0,8 z', fill: 'rgba(127,127,127,0.55)' }))),

        node(0, 0, '我（灵魂）', '加载即上线'),
        node(1, 0, '背包·便签', '和谁/时间/进度'),
        node(2, 0, '你', '屏幕外的人'),
        node(0, 1, '判断', '条件→判断→出处'),
        node(1, 1, '画像', '对一个人的印象'),
        node(0, 2, '原文', '一会话一文件'),
        node(0, 3, '收尾', '验→落盘→提炼→便签'),

        link([[220, 43], [170, 43]], 'e1'),
        link([[95, 66], [95, 100]], 'e2'),
        link([[95, 146], [95, 180]], 'e3'),
        link([[95, 226], [95, 260]], 'e4'),
        link([[220, 120], [170, 120]], 'e5'));
    }

    function Panel({ t }) {
      const label = t || ((key) => dictionaries.zh[key] || key);
      const [state, reload] = useStatus();

      if (state.status !== 'ready' || !state.data) {
        return h('div', { style: { padding: 20, ...muted } },
          label(state.status === 'error' ? 'failed' : 'loading'),
          state.error ? ` · ${state.error}` : '');
      }

      const d = state.data;
      const lastRun = d.lastRun || label('never');

      const openFolder = async () => {
        await fetch(routePath('/open'), { method: 'POST' });
      };

      return h('div', { style: { height: '100%', overflowY: 'auto', overflowX: 'hidden' } },
        h('div', { style: { padding: '16px 18px 48px', fontSize: 13, maxWidth: 660 } },

          h('div', { style: { display: 'flex', alignItems: 'baseline', gap: 10 } },
            h('div', { style: { fontSize: 16, fontWeight: 650 } }, label('title')),
            h('div', {
              style: { flex: 1, ...muted, fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, d.dir),
            h('button', { type: 'button', onClick: () => { void reload(); }, style: btn }, label('refresh'))),

          h('div', { style: { ...muted, fontSize: 11.5, margin: '4px 0 16px' } }, label('subtitle')),

          h('div', { style: card },
            h('div', { style: { fontSize: 12, opacity: 0.7, lineHeight: 1.7, marginBottom: 10 } }, label('openHint')),
            h('button', {
              type: 'button',
              onClick: () => { void openFolder(); },
              style: { ...btn, fontSize: 13, padding: '8px 18px' },
            }, label('open'))),

          h('div', { style: card },
            h('div', { style: { fontSize: 13, fontWeight: 600, marginBottom: 10 } }, label('tidying')),
            h('div', { style: { fontSize: 12.5, opacity: 0.85 } }, label('fixedTimes')),
            h('div', { style: { fontSize: 12.5, opacity: 0.75, lineHeight: 1.8, marginTop: 12 } }, label('manual')),
            h('div', { style: { marginTop: 14, fontSize: 12, ...muted } }, `${label('lastRun')}：${lastRun}`)),

          h('div', { style: card },
            h('div', { style: { fontSize: 13, fontWeight: 600, marginBottom: 8 } }, label('arch')),
            h('img', {
              src: routePath('/diagram'),
              alt: label('arch'),
              style: { width: '100%', maxWidth: 620, display: 'block', borderRadius: 8 },
            })),

          h('div', { style: { ...muted, fontSize: 11 } }, label('autoNote'))));
    }

    function MemoryIcon({ size }) {
      const box = size || 18;
      return h('svg', { viewBox: '0 0 32 32', width: box, height: box, 'aria-hidden': true },
        h('rect', { x: 5, y: 6, width: 22, height: 6, rx: 2, fill: 'currentColor', opacity: 0.85 }),
        h('rect', { x: 5, y: 14, width: 22, height: 6, rx: 2, fill: 'currentColor', opacity: 0.62 }),
        h('rect', { x: 5, y: 22, width: 22, height: 6, rx: 2, fill: 'currentColor', opacity: 0.4 }));
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'dsh-memory-v3: 词典');
        const t = ctx.locale.bind(NS);
        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 47,
          label: () => t('panel'),
          locale: NS,
        }, MemoryIcon));
        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
          inject: () => ({ t }),
        }, Panel));
        // 设置页的插件栏：同一块面板，含架构图。
        ctx.slots.inject('settings.section', function* () {
          yield ctx.slots.register({
            name: 'settings.section',
            id: 'dsh-memory-v3',
            order: 65,
            label: () => t('settingsNav'),
            inject: () => ({ t }),
          }, Panel);
        });
      },
    };
  },
});
