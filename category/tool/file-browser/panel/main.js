/*
 * 本地文件插件面板逻辑（L2 沙箱）。
 * 契约：docs/插件制作规范.md §6 —— postMessage 信封 + capability 请求，
 * 文件访问一律 `fs.listDir` / `fs.readFile`，根目录由宿主注入，插件只传相对路径。
 */
(function () {
  'use strict';

  var CHANNEL = 'perch-plugin-sdk';
  var VERSION = 1;
  var MAX_BYTES = 1024 * 1024;

  var el = {
    crumbs: document.getElementById('crumbs'),
    crumbRoot: document.getElementById('crumbRoot'),
    countPill: document.getElementById('countPill'),
    refreshBtn: document.getElementById('refreshBtn'),
    entries: document.getElementById('entries'),
    listEmpty: document.getElementById('listEmpty'),
    listHint: document.getElementById('listHint'),
    previewName: document.getElementById('previewName'),
    previewSize: document.getElementById('previewSize'),
    previewText: document.getElementById('previewText'),
    previewNote: document.getElementById('previewNote'),
    stateDot: document.getElementById('stateDot'),
    statusLine: document.getElementById('statusLine'),
  };

  var state = {
    hostReady: false,
    granted: [],
    config: {},
    relPath: '',
    rootName: '',
    listing: null,
    selected: '',
    pending: {},
    reqSeq: 0,
  };

  var MSG = {
    noPermission: '没有 fs.read 权限，请到设置里给「本地文件」授权。',
    noRoot: '还没指定目录。到设置 → 插件 → 参数设置里填一个本地目录（只读）。',
    notAuthorized: '这个目录还没被授权，请重新确认一次目录。',
    webOnly: '本地文件读取需要桌面端（鱼窝 App）。',
  };

  function setStatus(text, kind) {
    el.statusLine.textContent = text;
    el.stateDot.setAttribute('data-state', kind || 'idle');
  }

  function toHost(type, payload, withReply) {
    var msg = { channel: CHANNEL, version: VERSION, type: type, payload: payload };
    if (withReply) msg.requestId = 'req-' + Date.now() + '-' + ++state.reqSeq;
    window.parent.postMessage(msg, '*');
    return msg.requestId;
  }

  /** capability 请求：按 requestId 配对结果，10s 超时（宿主自身 5s 会先返回）。 */
  function request(capability, params) {
    return new Promise(function (resolve, reject) {
      var id = toHost('perch:plugin:request', { capability: capability, params: params }, true);
      if (!id) {
        reject(new Error('REQUEST_TIMEOUT'));
        return;
      }
      var timer = setTimeout(function () {
        delete state.pending[id];
        reject(new Error('REQUEST_TIMEOUT'));
      }, 10000);
      state.pending[id] = function (err, result) {
        clearTimeout(timer);
        if (err) reject(err);
        else resolve(result);
      };
    });
  }

  function applyTheme(name) {
    var raw = String(name || 'light').toLowerCase();
    var dark = raw.indexOf('dark') >= 0;
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  }

  function formatSize(bytes) {
    var n = Number(bytes) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  function absoluteRel() {
    return state.relPath;
  }

  function joinRel(base, name) {
    return base ? base + '/' + name : name;
  }

  function parentRel(rel) {
    var idx = rel.lastIndexOf('/');
    return idx < 0 ? '' : rel.slice(0, idx);
  }

  function renderCrumbs() {
    while (el.crumbs.firstChild) el.crumbs.removeChild(el.crumbs.firstChild);
    var root = document.createElement('span');
    root.className = 'fb-crumb is-root';
    root.textContent = state.rootName || '根目录';
    root.setAttribute('data-rel', '');
    el.crumbs.appendChild(root);

    var parts = state.relPath ? state.relPath.split('/') : [];
    var acc = '';
    parts.forEach(function (part) {
      acc = acc ? acc + '/' + part : part;
      var sep = document.createElement('span');
      sep.className = 'fb-sep';
      sep.textContent = '›';
      el.crumbs.appendChild(sep);
      var chip = document.createElement('span');
      chip.className = 'fb-crumb';
      chip.textContent = part;
      chip.setAttribute('data-rel', acc);
      el.crumbs.appendChild(chip);
    });
  }

  function currentDirEntries() {
    if (!state.listing) return [];
    // 只有「当前目录的列表」需要 ../ 上跳；根目录不给。
    return state.listing.entries;
  }

  function renderEntries() {
    while (el.entries.firstChild) el.entries.removeChild(el.entries.firstChild);
    if (!state.listing) {
      el.listEmpty.classList.remove('is-hidden');
      return;
    }
    var entries = currentDirEntries();
    var frag = document.createDocumentFragment();

    if (state.relPath) {
      frag.appendChild(makeRow({
        name: '返回上一层',
        relPath: parentRel(state.relPath),
        isDir: true,
        size: 0,
        mtime: 0,
        back: true,
      }));
    }

    entries.forEach(function (entry) {
      frag.appendChild(makeRow(entry));
    });
    el.entries.appendChild(frag);

    var hideEmpty = entries.length > 0 || state.relPath;
    el.listEmpty.classList.toggle('is-hidden', hideEmpty);
    if (!hideEmpty) el.listHint.textContent = '这个目录是空的';
    el.countPill.textContent = entries.length + ' 项' + (state.listing.truncated ? '（已截断）' : '');
  }

  function makeRow(entry) {
    var li = document.createElement('li');
    li.className = 'fb-row';
    li.setAttribute('data-rel', entry.relPath);
    li.setAttribute('role', 'button');
    li.setAttribute('tabindex', '0');
    if (entry.isDir) li.classList.add('is-dir');
    if (entry.back) li.classList.add('is-back');
    if (entry.relPath === state.selected) li.classList.add('is-selected');

    var glyph = document.createElement('span');
    glyph.className = entry.isDir ? 'fb-glyph is-dir' : 'fb-glyph';
    glyph.setAttribute('aria-hidden', 'true');
    li.appendChild(glyph);

    var name = document.createElement('span');
    name.className = 'fb-row-name';
    name.textContent = entry.name;
    li.appendChild(name);

    if (!entry.isDir) {
      var size = document.createElement('span');
      size.className = 'fb-row-size';
      size.textContent = formatSize(entry.size);
      li.appendChild(size);
    }
    return li;
  }

  function markSelected(rel) {
    state.selected = rel;
    var rows = el.entries.querySelectorAll('.fb-row');
    for (var i = 0; i < rows.length; i += 1) {
      rows[i].classList.toggle('is-selected', rows[i].getAttribute('data-rel') === rel);
    }
  }

  function describeError(err) {
    var code = (err && err.message ? String(err.message) : String(err || '')).trim();
    var head = code.split(':')[0];
    switch (head) {
      case 'ROOT_NOT_AUTHORIZED':
        return MSG.notAuthorized;
      case 'NOT_ALLOWED_ROOT':
        return '这个目录范围太大了（磁盘根目录 / 用户主目录），请选一个具体文件夹。';
      case 'PATH_ESCAPE':
      case 'BAD_PATH':
        return '路径不合法，已被宿主拦截。';
      case 'FILE_MISSING':
        return '文件已经不在了，刷新一下试试。';
      case 'FILE_TOO_LARGE':
        return '文件超过 1 MiB，暂不支持预览。';
      case 'BINARY_NOT_SUPPORTED':
        return '这是二进制文件（或非 UTF-8 编码），不做文本预览。';
      case 'NOT_A_FILE':
        return '这个条目不是文件。';
      case 'FS_UNAVAILABLE':
        return MSG.webOnly;
      default:
        return '读取失败：' + (code || '未知错误');
    }
  }

  function showLayoutError(text) {
    state.listing = null;
    el.listEmpty.classList.remove('is-hidden');
    el.listHint.textContent = text;
    el.countPill.textContent = '—';
    setStatus(text, 'warn');
  }

  function loadDir(relPath) {
    if (!state.granted.includes('fs.read')) {
      showLayoutError(MSG.noPermission);
      return Promise.resolve();
    }
    var rootDir = String(state.config.rootDir || '').trim();
    if (!rootDir) {
      showLayoutError(MSG.noRoot);
      return Promise.resolve();
    }
    setStatus('读取目录中…', 'busy');
    return request('fs.listDir', { relPath: relPath }).then(function (listing) {
      state.listing = listing;
      state.rootName = (listing && listing.rootName) || state.rootName;
      // 宿主返回的是「本次请求目录」的列表；用 relPath 记在 listing 上。
      state.relPath = (listing && listing.relPath) || relPath;
      renderCrumbs();
      renderEntries();
      el.listEmpty.classList.add('is-hidden');
      var count = listing && listing.entries ? listing.entries.length : 0;
      el.countPill.textContent = count + ' 项' + (listing && listing.truncated ? '（已截断）' : '');
      setStatus('已连接 · 只读', 'ok');
    }).catch(function (err) {
      showLayoutError(describeError(err));
    });
  }

  function resetPreview(text, note) {
    el.previewName.textContent = '未选择文件';
    el.previewSize.textContent = '';
    el.previewText.textContent = text;
    el.previewNote.textContent = note;
    el.previewText.classList.remove('is-mono-error');
  }

  function openFile(relPath) {
    if (!relPath) return Promise.resolve();
    if (!state.granted.includes('fs.read')) {
      setStatus(MSG.noPermission, 'warn');
      return Promise.resolve();
    }
    markSelected(relPath);
    el.previewName.textContent = relPath.split('/').pop();
    el.previewSize.textContent = '读取中…';
    el.previewText.textContent = '';
    el.previewNote.textContent = '只读 · 单文件上限 1 MiB';
    return request('fs.readFile', { relPath: relPath, maxBytes: MAX_BYTES }).then(function (file) {
      el.previewName.textContent = relPath.split('/').pop();
      el.previewSize.textContent = formatSize(file && file.bytes);
      el.previewText.textContent = file && typeof file.text === 'string' ? file.text : '';
      el.previewNote.textContent = '只读预览 · UTF-8 文本 · 单文件上限 1 MiB';
      setStatus('已读取 ' + (relPath.split('/').pop() || ''), 'ok');
    }).catch(function (err) {
      el.previewSize.textContent = '';
      el.previewText.textContent = '';
      el.previewText.classList.add('is-mono-error');
      el.previewText.textContent = describeError(err);
      setStatus(describeError(err), 'warn');
    });
  }

  function handleRowActivate(row) {
    if (!row) return;
    var rel = row.getAttribute('data-rel') || '';
    if (row.classList.contains('is-dir')) {
      state.selected = '';
      resetPreview('左侧选一个文件，这里显示文本内容。', '只读 · 单文件上限 1 MiB · 二进制文件不支持预览');
      loadDir(rel);
      return;
    }
    openFile(rel);
  }

  el.entries.addEventListener('click', function (event) {
    var row = event.target && event.target.closest ? event.target.closest('.fb-row') : null;
    handleRowActivate(row);
  });

  el.entries.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    var row = event.target && event.target.closest ? event.target.closest('.fb-row') : null;
    if (!row) return;
    event.preventDefault();
    handleRowActivate(row);
  });

  el.crumbs.addEventListener('click', function (event) {
    var chip = event.target && event.target.closest ? event.target.closest('.fb-crumb') : null;
    if (!chip) return;
    var rel = chip.getAttribute('data-rel') || '';
    if (rel === state.relPath) return;
    loadDir(rel);
  });

  el.refreshBtn.addEventListener('click', function () {
    loadDir(absoluteRel());
  });

  window.addEventListener('message', function (event) {
    var msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.version !== VERSION) return;

    switch (msg.type) {
      case 'perch:host:ready':
        state.hostReady = true;
        state.granted = ((msg.payload && msg.payload.grantedPermissions) || []).slice();
        // 先拿配置再列目录：rootDir 决定读哪里。
        toHost('perch:plugin:ready', { version: '1.0.0' }, false);
        if (!state.granted.includes('fs.read')) {
          showLayoutError(MSG.noPermission);
        } else {
          setStatus('已握手，等待配置…', 'busy');
        }
        break;

      case 'perch:host:context': {
        // 跟随宿主主题：面板在深色界面里也走深墨绿，不要亮成一块白。
        applyTheme(msg.payload && msg.payload.theme);
        break;
      }

      case 'perch:host:config': {
        var next = (msg.payload && msg.payload.config) || {};
        var prevRoot = String(state.config.rootDir || '');
        state.config = Object.assign({}, state.config, next);
        if (state.hostReady && String(state.config.rootDir || '') !== prevRoot) {
          state.selected = '';
          resetPreview('左侧选一个文件，这里显示文本内容。', '只读 · 单文件上限 1 MiB');
          loadDir('');
        } else if (state.hostReady && !state.listing && state.granted.includes('fs.read')) {
          loadDir('');
        }
        break;
      }

      case 'perch:host:permission:changed': {
        state.granted = ((msg.payload && msg.payload.permissions) || [])
          .filter(function (p) { return p.granted; })
          .map(function (p) { return p.id; });
        if (!state.granted.includes('fs.read')) {
          showLayoutError(MSG.noPermission);
        } else {
          loadDir(absoluteRel());
        }
        break;
      }

      case 'perch:host:action:result': {
        var payload = msg.payload || {};
        var cb = state.pending[payload.requestId];
        if (!cb) return;
        delete state.pending[payload.requestId];
        if (payload.ok) cb(null, payload.result);
        else cb(new Error(payload.error || 'HOST_ERROR'));
        break;
      }

      case 'perch:host:shutdown':
        setStatus('宿主已关闭面板', 'idle');
        break;

      default:
        break;
    }
  });
})();
