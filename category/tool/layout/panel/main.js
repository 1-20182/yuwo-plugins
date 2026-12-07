/*
 * 布局实验 · 逻辑。
 *
 * 唯一能力：layout.patch。请求里只有白名单 anchor 名与数字/布尔，
 * 没有选择器、没有 CSS 字符串 —— 这是宿主刻意不留的口子。
 */
(function () {
  'use strict';

  var CHANNEL = 'perch-plugin-sdk';
  var VERSION = 1;
  var STORAGE_KEY = 'layout-prefs';

  var connEl = document.getElementById('connState');
  var sidebarEl = document.getElementById('toggleSidebar');
  var railEl = document.getElementById('toggleRail');
  var narrowEl = document.getElementById('toggleNarrow');
  var applyBtn = document.getElementById('applyBtn');
  var clearBtn = document.getElementById('clearBtn');
  var resultEl = document.getElementById('resultLine');
  var metaEl = document.getElementById('metaLine');

  var ready = false;
  var granted = [];
  var pending = {};
  var prefs = { hideSidebar: false, hideRail: false, narrowMessages: false };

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
    return requestId;
  }

  function has(id) {
    return granted.indexOf(id) !== -1;
  }

  function setResult(text, tone) {
    window.__layoutResult = String(text || '');
    resultEl.textContent = window.__layoutResult;
    resultEl.dataset.tone = tone || '';
  }

  function setMeta(text) {
    window.__layoutMeta = String(text || '');
    metaEl.textContent = window.__layoutMeta;
  }

  function explain(code) {
    switch (String(code || '')) {
      case 'LAYOUT_DENIED':
        return '宿主拒绝了这次布局改动（锚点不在白名单 / 操作越界）。';
      case 'SAFE_MODE':
        return '布局安全模式已开启：这次不会应用任何 layout.patch。到「设置 → 高级」可以恢复默认布局或退出安全模式。';
      case 'DEVELOPER_MODE_REQUIRED':
        return 'layout.patch 需要开发者模式：设置 → 插件市场 → 高级 · 开发者模式。';
      case 'PERMISSION_DENIED':
        return '你没有授权 layout.patch，装插件时勾上它才能改布局。';
      case 'REQUEST_TIMEOUT':
        return '宿主等太久了，这次布局没有生效。';
      default:
        return '布局改动失败：' + (code || '未知错误');
    }
  }

  /** 三个开关 → layout.patch 的 patches 数组（只有锚点名与布尔/数字）。 */
  function buildPatches() {
    var patches = [];
    if (prefs.hideSidebar) patches.push({ anchor: 'sidebar', hide: true });
    if (prefs.hideRail) patches.push({ anchor: 'rail', hide: true });
    if (prefs.narrowMessages) patches.push({ anchor: 'messages', width: 620 });
    return patches;
  }

  function syncUi() {
    sidebarEl.checked = !!prefs.hideSidebar;
    railEl.checked = !!prefs.hideRail;
    narrowEl.checked = !!prefs.narrowMessages;
    var ok = has('layout.patch');
    applyBtn.disabled = !ok;
    clearBtn.disabled = !ok;
    if (!ok) setResult('没拿到 layout.patch 权限：卸载后重装，并在权限卡里勾上它。', 'error');
  }

  function savePrefs() {
    if (has('storage.local')) {
      request('storage.set', { key: STORAGE_KEY, value: prefs });
    }
  }

  function apply() {
    if (!ready || !has('layout.patch')) return;
    var patches = buildPatches();
    if (!patches.length) {
      // 全关 = 撤回自己的全部改动，比"什么都不做"更符合直觉。
      clear();
      return;
    }
    applyBtn.disabled = true;
    applyBtn.textContent = '应用中…';
    window.__layoutApplied = null;
    request('layout.patch', { patches: patches }, function (ok, result, error) {
      applyBtn.disabled = false;
      applyBtn.textContent = '应用布局';
      if (!ok) {
        setResult(explain(error), 'error');
        return;
      }
      window.__layoutApplied = result;
      var names = (result.applied || []).map(function (p) {
        return p.anchor + (p.hide ? '·隐藏' : p.width ? '·' + p.width + 'px' : '');
      });
      setResult('已应用：' + (names.join('、') || '（无）'), 'ok');
      setMeta(
        '可撤销 ' + result.undoSteps + ' 步' + (result.safeMode ? ' · 安全模式开启中' : ''),
      );
      savePrefs();
    });
  }

  function clear() {
    if (!ready || !has('layout.patch')) return;
    request('layout.patch', { clear: true }, function (ok, result, error) {
      if (!ok) {
        setResult(explain(error), 'error');
        return;
      }
      window.__layoutApplied = null;
      setResult(result && result.cleared ? '已交还控制权，界面回到宿主默认布局' : '本来就没有改动', 'ok');
      setMeta('可撤销 ' + ((result && result.undoSteps) || 0) + ' 步');
    });
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.channel !== CHANNEL || data.version !== VERSION) return;

    if (data.type === 'perch:host:ready') {
      ready = true;
      granted = (data.payload && data.payload.grantedPermissions) || [];
      connEl.textContent = '已连接 · ' + granted.length + ' 项权限';
      post('perch:plugin:ready', { version: '1.0.0' });
      // 恢复上次的开关（storage.get 只读自己的命名空间）
      request('storage.get', { key: STORAGE_KEY }, function (ok, value) {
        if (ok && value && typeof value === 'object') {
          prefs.hideSidebar = !!value.hideSidebar;
          prefs.hideRail = !!value.hideRail;
          prefs.narrowMessages = !!value.narrowMessages;
        }
        syncUi();
      });
      syncUi();
      return;
    }

    if (data.type === 'perch:host:permission:changed') {
      granted = ((data.payload && data.payload.permissions) || [])
        .filter(function (p) { return p.granted; })
        .map(function (p) { return p.id; });
      syncUi();
      return;
    }

    if (data.type === 'perch:host:slot') {
      syncUi();
      return;
    }

    if (data.type === 'perch:host:action:result') {
      // 宿主把 requestId 放在 payload 里（信封顶层没有），照它回查 pending。
      var payload = data.payload || {};
      var cb = pending[payload.requestId];
      delete pending[payload.requestId];
      if (!cb) return;
      if (payload.ok) cb(true, payload.result, null);
      else cb(false, null, payload.error || 'HOST_ERROR');
    }
  });

  applyBtn.addEventListener('click', apply);
  clearBtn.addEventListener('click', clear);
  [sidebarEl, railEl, narrowEl].forEach(function (el) {
    el.addEventListener('change', function () {
      prefs.hideSidebar = sidebarEl.checked;
      prefs.hideRail = railEl.checked;
      prefs.narrowMessages = narrowEl.checked;
      apply();
    });
  });

  syncUi();
})();
