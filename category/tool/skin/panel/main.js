/*
 * 主题皮肤 · 面板逻辑。
 * 能力只用三个：theme.patch（改 token）、storage.local（记住选择）、ui.openPanel（设置页入口）。
 * 每套皮肤最多 10 个 token（宿主单次上限 12），只碰颜色/圆角/字号。
 */
(function () {
  'use strict';

  var CHANNEL = 'perch-plugin-sdk';
  var VERSION = 1;
  var STORAGE_KEY = 'active-skin';

  var SKINS = [
    {
      key: 'deep-sea',
      name: '深夜海',
      note: '冷蓝、圆润、字大一点',
      swatch: ['#2F6B8F', '#E3EDF4', '#F1F4F6'],
      patch: {
        '--accent': '#2F6B8F',
        '--accent-hover': '#275B7A',
        '--accent-soft': '#E8F0F5',
        '--accent-ink': '#1F4C68',
        '--accent-edge': '#B9CCD9',
        '--bubble-self-bg': '#CFE2EF',
        '--bubble-self-fg': '#17303F',
        '--bubble-peer-bg': '#EDF2F7',
        '--r-bubble': '14px',
        '--msg-font-size': '15px'
      }
    },
    {
      key: 'blue-morning',
      name: '蔚蓝晨',
      note: '清爽的蓝，气泡更方一点',
      swatch: ['#2D6CC4', '#E2ECFA', '#F2F5FA'],
      patch: {
        '--accent': '#2D6CC4',
        '--accent-hover': '#2559A3',
        '--accent-soft': '#E6EEFA',
        '--accent-ink': '#1D4A8A',
        '--accent-edge': '#B9CCE8',
        '--bubble-self-bg': '#D6E5FA',
        '--bubble-self-fg': '#16304F',
        '--bubble-peer-bg': '#EEF3FB',
        '--r-bubble': '10px',
        '--msg-font-size': '14px'
      }
    },
    {
      key: 'sand',
      name: '浅沙',
      note: '暖米色，圆角最大',
      swatch: ['#A8763E', '#F5EBDC', '#F7F3EC'],
      patch: {
        '--accent': '#A8763E',
        '--accent-hover': '#8E6231',
        '--accent-soft': '#F7EFE2',
        '--accent-ink': '#6E4A22',
        '--accent-edge': '#E0CDB2',
        '--bubble-self-bg': '#F1E1C8',
        '--bubble-self-fg': '#3D2C17',
        '--bubble-peer-bg': '#F7F1E6',
        '--r-bubble': '18px',
        '--msg-font-size': '15px'
      }
    },
    {
      key: 'ink-green',
      name: '墨绿',
      note: '鱼窝本色的深一档',
      swatch: ['#2E6B4F', '#DCEDE4', '#F1F5F2'],
      patch: {
        '--accent': '#2E6B4F',
        '--accent-hover': '#255840',
        '--accent-soft': '#E9F2ED',
        '--accent-ink': '#1C4735',
        '--accent-edge': '#BBD3C6',
        '--bubble-self-bg': '#CAE5D6',
        '--bubble-self-fg': '#12301F',
        '--bubble-peer-bg': '#ECF3EE',
        '--r-bubble': '12px',
        '--msg-font-size': '14px'
      }
    }
  ];

  var connEl = document.getElementById('connState');
  var listEl = document.getElementById('skinList');
  var resetBtn = document.getElementById('resetBtn');
  var activeEl = document.getElementById('activeLabel');
  var resultEl = document.getElementById('resultLine');

  var ready = false;
  var granted = [];
  var activeKey = '';
  var pending = {};

  function has(id) { return granted.indexOf(id) !== -1; }

  function setResult(text) {
    window.__skinResult = String(text);
    resultEl.textContent = window.__skinResult;
  }

  function post(type, payload, requestId) {
    var msg = { channel: CHANNEL, version: VERSION, type: type, payload: payload };
    if (requestId) msg.requestId = requestId;
    window.parent.postMessage(msg, '*');
    return msg.requestId;
  }

  function request(capability, params, onDone) {
    if (!ready) return;
    var requestId = 'req-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    if (onDone) pending[requestId] = onDone;
    post('perch:plugin:request', { capability: capability, params: params || {} }, requestId);
  }

  function renderList() {
    listEl.innerHTML = '';
    SKINS.forEach(function (skin) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'skin-card' + (activeKey === skin.key ? ' is-active' : '');
      card.setAttribute('data-skin', skin.key);
      card.setAttribute('data-skin-name', skin.name);

      var dots = document.createElement('span');
      dots.className = 'skin-dots';
      skin.swatch.forEach(function (color) {
        var dot = document.createElement('i');
        dot.style.background = color;
        dots.appendChild(dot);
      });

      var name = document.createElement('strong');
      name.textContent = skin.name;

      var note = document.createElement('small');
      note.textContent = skin.note;

      card.appendChild(dots);
      card.appendChild(name);
      card.appendChild(note);
      card.addEventListener('click', function () { applySkin(skin.key, true); });
      listEl.appendChild(card);
    });
  }

  function syncActiveLabel() {
    var found = SKINS.filter(function (s) { return s.key === activeKey; })[0];
    activeEl.textContent = '当前：' + (found ? found.name : '跟随鱼窝');
    window.__skinActive = found ? found.key : '';
  }

  /** 应用一套皮肤；remember=true 时同时记住（启动后自动复原）。 */
  function applySkin(key, remember) {
    var skin = SKINS.filter(function (s) { return s.key === key; })[0];
    if (!skin) return;
    if (!has('theme.patch')) {
      setResult('缺少 theme.patch 权限');
      return;
    }
    request('theme.patch', { patch: skin.patch }, function (result) {
      if (!result.ok) {
        setResult('应用失败：' + String(result.error || 'unknown'));
        return;
      }
      var applied = (result.result && result.result.applied) || [];
      activeKey = key;
      syncActiveLabel();
      renderList();
      setResult('已应用「' + skin.name + '」· ' + applied.length + ' 个 token');
      if (remember && has('storage.local')) {
        request('storage.set', { key: STORAGE_KEY, value: key });
      }
    });
  }

  /** 恢复默认：让宿主把本插件写过的 token 全部撤掉（回到主题文件的值）。 */
  function resetDefault() {
    if (!has('theme.patch')) return;
    request('theme.patch', { clear: true }, function (result) {
      if (!result.ok) {
        setResult('恢复失败：' + String(result.error || 'unknown'));
        return;
      }
      activeKey = '';
      syncActiveLabel();
      renderList();
      setResult('已恢复默认皮肤');
      if (has('storage.local')) request('storage.set', { key: STORAGE_KEY, value: '' });
    });
  }

  resetBtn.addEventListener('click', resetDefault);

  window.addEventListener('message', function (event) {
    var msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.version !== VERSION) return;

    switch (msg.type) {
      case 'perch:host:ready': {
        ready = true;
        granted = (msg.payload && msg.payload.grantedPermissions) || [];
        window.__skinGranted = granted.slice();
        connEl.textContent = '已连接 · ' + granted.length + ' 项权限';
        resetBtn.disabled = !has('theme.patch');
        renderList();
        post('perch:plugin:ready', { version: '1.0.0' });
        break;
      }

      case 'perch:host:context':
        if (msg.payload && msg.payload.theme) {
          document.documentElement.dataset.theme =
            String(msg.payload.theme).indexOf('dark') >= 0 ? 'dark' : 'light';
        }
        break;

      case 'perch:host:slot':
        // 设置页里的「打开」入口：插件自己把面板弹出来。
        if (has('ui.openPanel')) {
          request('ui.openPanel', { slotId: 'skin-page' });
        }
        break;

      case 'perch:host:hook': {
        var data = msg.payload || {};
        if (data.hook === 'onStartup') {
          // 启动后恢复上次选的皮肤（读 storage.local → 重新 patch）。
          request('storage.get', { key: STORAGE_KEY }, function (result) {
            var stored = result.ok ? String(result.result || '') : '';
            if (stored) applySkin(stored, false);
          });
        }
        post('perch:plugin:hook:result', { requestId: data.requestId, result: { ok: true } }, data.requestId);
        break;
      }

      case 'perch:host:permission:changed':
        granted = ((msg.payload && msg.payload.permissions) || [])
          .filter(function (p) { return p.granted; })
          .map(function (p) { return p.id; });
        resetBtn.disabled = !has('theme.patch');
        break;

      case 'perch:host:action:result': {
        var result = msg.payload || {};
        var done = result.requestId ? pending[result.requestId] : null;
        if (done) {
          delete pending[result.requestId];
          done(result);
        }
        break;
      }

      case 'perch:host:shutdown':
        connEl.textContent = '正在退出…';
        break;

      default:
        break;
    }
  });
})();
