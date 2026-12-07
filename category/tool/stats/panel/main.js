/*
 * 数据面板 · 逻辑。
 *
 * 只用一个能力：db.query（只读）。所有统计都是**真 SQL 真跑**出来的，没有编数字。
 *
 * 为什么不用参数绑定：宿主的 db.query 只接受一条 SQL 文本（刻意不做参数通道，
 * 免得给注入留口子）。这里的数字全部由 JS 算出后拼进 SQL，且经过 Number() 夹取，
 * 不可能带进任意字符。
 */
(function () {
  'use strict';

  var CHANNEL = 'perch-plugin-sdk';
  var VERSION = 1;
  var DAY_MS = 24 * 60 * 60 * 1000;

  var connEl = document.getElementById('connState');
  var refreshBtn = document.getElementById('refreshBtn');
  var resultEl = document.getElementById('resultLine');
  var metaEl = document.getElementById('metaLine');
  var longestLineEl = document.getElementById('longestLine');
  var longestTitleEl = document.getElementById('longestTitle');
  var roleListEl = document.getElementById('roleList');

  var ready = false;
  var granted = [];
  var busy = false;
  var pending = {};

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
    window.__statsResult = String(text || '');
    resultEl.textContent = window.__statsResult;
    resultEl.dataset.tone = tone || '';
  }

  function setMeta(text) {
    window.__statsMeta = String(text || '');
    metaEl.textContent = window.__statsMeta;
  }

  function num(value) {
    var n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  function fmt(n) {
    return num(n).toLocaleString('zh-CN');
  }

  /** 一条只读查询：成功后把结果行数组交给 cb。 */
  function query(sql, label, cb) {
    request('db.query', { sql: sql }, function (ok, result, error) {
      if (!ok) {
        setResult(explain(error, label), 'error');
        return;
      }
      window.__statsQueries = window.__statsQueries || [];
      window.__statsQueries.push({
        label: label,
        sql: sql,
        rowCount: result.rowCount,
        columns: result.columns,
        elapsedMs: result.elapsedMs,
        truncated: result.truncated,
        maskedColumns: result.maskedColumns,
      });
      cb(result.rows || [], result);
    });
  }

  function explain(code, label) {
    switch (String(code || '')) {
      case 'DB_DENIED':
        return '这条统计被宿主的只读校验拒绝了（' + label + '）：' + (window.__lastError || '');
      case 'DB_UNAVAILABLE':
        return '本机还没有可读的聊天数据库（先在桌面端聊几句再回来）。';
      case 'DB_TIMEOUT':
        return '查询超过 3 秒被中断了，先缩小统计范围。';
      case 'PERMISSION_DENIED':
        return '你没有授权「读本地数据库」，装插件时勾上 db.query 才能统计。';
      case 'DEVELOPER_MODE_REQUIRED':
        return '这个能力需要开发者模式：设置 → 插件市场 → 高级 · 开发者模式。';
      case 'REQUEST_TIMEOUT':
        return '宿主等太久了（8 秒），这次统计放弃。';
      default:
        return '统计失败：' + (code || '未知错误');
    }
  }

  function renderRoles(rows) {
    roleListEl.innerHTML = '';
    if (!rows.length) {
      roleListEl.innerHTML = '<li class="st-role-empty">（还没有消息）</li>';
      return;
    }
    rows.forEach(function (row) {
      var li = document.createElement('li');
      var name = document.createElement('span');
      name.textContent = String(row.role || '（未知角色）');
      var value = document.createElement('strong');
      value.textContent = fmt(row.n) + ' 条';
      li.appendChild(name);
      li.appendChild(value);
      roleListEl.appendChild(li);
    });
  }

  function loadStats() {
    if (busy || !ready) return;
    busy = true;
    refreshBtn.disabled = true;
    refreshBtn.textContent = '统计中…';
    setResult('', '');
    window.__statsQueries = [];
    var startedAt = Date.now();
    var steps = 0;
    var total = 6;

    function done() {
      steps += 1;
      if (steps < total) return;
      busy = false;
      refreshBtn.disabled = false;
      refreshBtn.textContent = '刷新统计';
      setResult('统计完成：' + total + ' 条只读查询，共 ' + (Date.now() - startedAt) + ' ms', 'ok');
      setMeta('全部结果来自 db.query（只读、限表、脱敏）');
    }

    query('SELECT count(*) AS n FROM conversations', '会话数', function (rows) {
      document.getElementById('statConversations').textContent = fmt(rows[0] && rows[0].n);
      done();
    });

    query('SELECT count(*) AS n FROM messages', '消息数', function (rows) {
      document.getElementById('statMessages').textContent = fmt(rows[0] && rows[0].n);
      done();
    });

    query('SELECT count(*) AS n FROM characters', '伙伴数', function (rows) {
      document.getElementById('statCompanions').textContent = fmt(rows[0] && rows[0].n);
      done();
    });

    query(
      'SELECT conversation_id, count(*) AS n FROM messages GROUP BY conversation_id ORDER BY n DESC LIMIT 1',
      '最长会话',
      function (rows) {
        var row = rows[0];
        document.getElementById('statLongest').textContent = row ? fmt(row.n) : '—';
        window.__statsLongestConversationId = row ? String(row.conversation_id) : '';
        if (!row) {
          longestLineEl.textContent = '（还没有消息）';
          done();
          return;
        }
        var id = String(row.conversation_id);
        query(
          "SELECT id, title, last_message_at FROM conversations WHERE id = '" +
            id.replace(/'/g, "''") +
            "' LIMIT 1",
          '最长会话标题',
          function (titleRows) {
            var conv = titleRows[0];
            longestTitleEl.textContent = conv ? String(conv.title || '(未命名)') : '(读不到标题)';
            longestLineEl.textContent =
              id + ' · ' + fmt(row.n) + ' 条消息' + (conv && conv.last_message_at
                ? ' · 最后一条 ' + new Date(num(conv.last_message_at)).toLocaleString('zh-CN')
                : '');
            done();
          },
        );
      },
    );

    query("SELECT role, count(*) AS n FROM messages GROUP BY role ORDER BY n DESC", '角色分布', function (rows) {
      renderRoles(rows);
      done();
    });

    // 最近 N 天：N 由设置项夹到 1–365，再拼成数字字面量（不可能带进任意字符）。
    var days = 7;
    var cfg = null;
    try {
      cfg = window.__perchConfig || null;
    } catch (err) {
      cfg = null;
    }
    if (cfg && cfg.activeDays) {
      days = Math.min(365, Math.max(1, Math.round(Number(cfg.activeDays) || 7)));
    }
    var since = Date.now() - days * DAY_MS;
    query(
      'SELECT count(*) AS n FROM messages WHERE created_at >= ' + Math.round(since),
      '最近 ' + days + ' 天消息',
      function (rows) {
        window.__statsRecent = num(rows[0] && rows[0].n);
        setMeta(
          '最近 ' + days + ' 天：' + fmt(window.__statsRecent) + ' 条消息 · 全部结果来自 db.query（只读）',
        );
        done();
      },
    );
  }

  function renderConnection(state) {
    connEl.textContent = state;
    window.__statsConn = state;
  }

  window.addEventListener('message', function (event) {
    var data = event.data;
    if (!data || data.channel !== CHANNEL || data.version !== VERSION) return;

    if (data.type === 'perch:host:ready') {
      ready = true;
      granted = (data.payload && data.payload.grantedPermissions) || [];
      if (data.payload && data.payload.config) window.__perchConfig = data.payload.config;
      renderConnection('已连接 · ' + granted.length + ' 项权限');
      post('perch:plugin:ready', { version: '1.0.0' });
      syncPermission();
      return;
    }

    if (data.type === 'perch:host:context' || data.type === 'perch:host:config') {
      if (data.payload && data.payload.config) window.__perchConfig = data.payload.config;
      return;
    }

    if (data.type === 'perch:host:permission:changed') {
      granted = ((data.payload && data.payload.permissions) || [])
        .filter(function (p) { return p.granted; })
        .map(function (p) { return p.id; });
      syncPermission();
      return;
    }

    if (data.type === 'perch:host:slot') {
      syncPermission();
      loadStats();
      return;
    }

    if (data.type === 'perch:host:action:result') {
      // 宿主把 requestId 放在 payload 里（信封顶层没有），照它回查 pending。
      var payload = data.payload || {};
      var cb = pending[payload.requestId];
      delete pending[payload.requestId];
      if (!cb) return;
      if (payload.ok) {
        cb(true, payload.result, null);
      } else {
        window.__lastError = payload.error || '';
        cb(false, null, payload.error || 'HOST_ERROR');
      }
    }
  });

  function syncPermission() {
    var ok = has('db.query');
    refreshBtn.disabled = !ok || busy;
    refreshBtn.textContent = ok ? (busy ? '统计中…' : '刷新统计') : '未授权 db.query';
    if (!ok) setResult('没拿到 db.query 权限：卸载后重装，并在权限卡里勾上「读本地数据库」。', 'error');
    if (ok && !busy) loadStats();
  }

  refreshBtn.addEventListener('click', loadStats);
  syncPermission();
})();
