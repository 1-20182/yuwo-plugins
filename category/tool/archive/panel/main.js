/*
 * 会话存档 · 插件逻辑（无挂载点，纯钩子插件）。
 *
 * 数据流：
 *   onReceive / afterSend  →  当天条目进内存 + storage.local
 *                          →  fs.writeFile(`YYYY-MM-DD.md`, overwrite)
 *                          →  ui.toast（可关）
 *
 * 为什么整份重写而不是追加：插件的写能力是「只能新建/覆盖、不能删除」，
 * 没有 append 也没有 read；所以当天条目在本机缓存（storage.local）里累加，
 * 每次把整天的 Markdown 重新写一遍 —— 重启后也能接着往下写，不会丢。
 */
(function () {
  'use strict';

  var CHANNEL = 'perch-plugin-sdk';
  var VERSION = 1;
  var STORAGE_KEY = 'archive-days';
  var MAX_ENTRIES_PER_DAY = 500;

  var connEl = document.getElementById('connState');
  var lastEl = document.getElementById('lastArchive');

  var ready = false;
  var granted = [];
  var config = { enabled: true, includeUser: false, notify: true, rootDir: '' };
  var days = {};
  var pending = {};
  var queue = Promise.resolve();
  var warnedNoRoot = false;

  function has(id) { return granted.indexOf(id) !== -1; }

  function post(type, payload, requestId) {
    var msg = { channel: CHANNEL, version: VERSION, type: type, payload: payload };
    if (requestId) msg.requestId = requestId;
    window.parent.postMessage(msg, '*');
    return msg.requestId;
  }

  function request(capability, params) {
    return new Promise(function (resolve) {
      if (!ready) { resolve({ ok: false, error: 'NOT_READY' }); return; }
      var requestId = 'req-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
      pending[requestId] = resolve;
      post('perch:plugin:request', { capability: capability, params: params || {} }, requestId);
    });
  }

  function pad(n) { return String(n).padStart(2, '0'); }

  function dayKey(date) {
    var d = date || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function clockText(date) {
    var d = date || new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function toast(text) {
    if (config.notify === false) return;
    if (!has('ui.toast')) return;
    void request('ui.toast', { text: text });
  }

  function setLast(text) {
    window.__archiveLast = String(text);
    if (lastEl) lastEl.textContent = window.__archiveLast;
  }

  /** 当天条目 → 一份完整 Markdown（整份覆盖写入，不依赖 append）。 */
  function renderMarkdown(key, entries) {
    var lines = ['# 会话存档 · ' + key, '', '> 由「会话存档」插件自动写入，共 ' + entries.length + ' 条。', ''];
    entries.forEach(function (entry) {
      lines.push('## ' + entry.at + ' · ' + (entry.role === 'self' ? '我' : 'AI'));
      lines.push('');
      lines.push(String(entry.text || '').trim());
      lines.push('');
    });
    return lines.join('\n');
  }

  function persistDays() {
    void request('storage.set', { key: STORAGE_KEY, value: days });
  }

  /** 一条消息 → 写进当天文件。串行执行，避免两次写互相覆盖。 */
  function archive(role, text) {
    if (config.enabled === false) return;
    if (!String(text || '').trim()) return;
    if (!config.rootDir) {
      if (!warnedNoRoot) {
        warnedNoRoot = true;
        setLast('还没有设置存档目录，暂未写入');
        toast('会话存档：还没有设置存档目录，暂未写入');
      }
      return;
    }
    if (!has('fs.write')) {
      setLast('缺少 fs.write 权限，暂未写入');
      return;
    }
    var key = dayKey();
    var entries = days[key] || (days[key] = []);
    entries.push({ at: clockText(), role: role, text: String(text) });
    if (entries.length > MAX_ENTRIES_PER_DAY) entries.splice(0, entries.length - MAX_ENTRIES_PER_DAY);
    persistDays();
    var markdown = renderMarkdown(key, entries);
    queue = queue.then(function () {
      return request('fs.writeFile', {
        relPath: key + '.md',
        text: markdown,
        overwrite: true
      }).then(function (result) {
        if (result && result.ok) {
          var bytes = (result.result && result.result.bytes) || markdown.length;
          setLast('已存档 ' + entries.length + ' 条 → ' + key + '.md（' + bytes + ' 字节）');
          window.__archiveWrites = (window.__archiveWrites || 0) + 1;
          toast('已存档到 ' + key + '.md');
        } else {
          var code = String((result && result.error) || 'unknown');
          setLast('存档失败：' + code);
          toast('会话存档失败：' + code);
        }
      });
    });
  }

  window.addEventListener('message', function (event) {
    var msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.version !== VERSION) return;

    switch (msg.type) {
      case 'perch:host:ready': {
        ready = true;
        granted = (msg.payload && msg.payload.grantedPermissions) || [];
        window.__archiveGranted = granted.slice();
        if (connEl) connEl.textContent = '已连接 · ' + granted.length + ' 项权限';
        post('perch:plugin:ready', { version: '1.0.0' });
        void request('storage.get', { key: STORAGE_KEY }).then(function (result) {
          var stored = result && result.ok ? result.result : null;
          days = stored && typeof stored === 'object' ? stored : {};
          window.__archiveDays = Object.keys(days).length;
        });
        break;
      }

      case 'perch:host:config':
        if (msg.payload && msg.payload.config) {
          config = Object.assign({}, config, msg.payload.config);
          window.__archiveConfig = config;
          if (connEl) {
            connEl.textContent = '已连接 · ' + (config.enabled === false ? '存档已关闭' : '存档中');
          }
        }
        break;

      case 'perch:host:context':
        if (msg.payload && msg.payload.theme) {
          document.documentElement.dataset.theme =
            String(msg.payload.theme).indexOf('dark') >= 0 ? 'dark' : 'light';
        }
        break;

      case 'perch:host:permission:changed':
        granted = ((msg.payload && msg.payload.permissions) || [])
          .filter(function (p) { return p.granted; })
          .map(function (p) { return p.id; });
        break;

      case 'perch:host:hook': {
        var data = msg.payload || {};
        var args = data.payload || {};
        if (data.hook === 'onReceive') {
          archive('ai', args.text || '');
        } else if (data.hook === 'afterSend') {
          if (config.includeUser !== false) archive('self', args.text || '');
        }
        post('perch:plugin:hook:result', { requestId: data.requestId, result: { ok: true } }, data.requestId);
        break;
      }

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
        if (connEl) connEl.textContent = '正在退出…';
        break;

      default:
        break;
    }
  });
})();
