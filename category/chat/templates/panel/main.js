/*
 * 快捷模板 · 面板逻辑。
 * 能力只用三个：storage.local（存模板）、ui.setDraft（写草稿）、ui.toast（提示）。
 * 所有跨进程动作都走 postMessage SDK，面板里不碰宿主 DOM。
 */
(function () {
  'use strict';

  var CHANNEL = 'perch-plugin-sdk';
  var VERSION = 1;
  var STORAGE_KEY = 'template-book';

  var DEFAULTS = [
    {
      name: '帮我处理',
      items: [
        '帮我总结这段内容，抓住三个要点。',
        '写得正式一点，适合发给同事看。',
        '列成表格，两列：项目、说明。',
        '改得更简洁一些，别删掉信息。'
      ]
    },
    {
      name: '翻译',
      items: [
        '翻译成英文，保持语气自然。',
        '翻译成中文，专有名词保留原文。'
      ]
    },
    {
      name: '换个口吻',
      items: [
        '用产品经理的口吻写一段需求描述。',
        '用哄睡的语气说一句话。'
      ]
    }
  ];

  var connEl = document.getElementById('connState');
  var groupsEl = document.getElementById('groups');
  var resultEl = document.getElementById('resultLine');
  var editBtn = document.getElementById('editBtn');
  var resetBtn = document.getElementById('resetBtn');
  var addForm = document.getElementById('addForm');
  var addText = document.getElementById('addText');
  var addGroup = document.getElementById('addGroup');

  var ready = false;
  var granted = [];
  var editing = false;
  var book = null;
  var pending = {};

  function setResult(text) {
    window.__tplResult = String(text);
    resultEl.textContent = window.__tplResult;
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

  function has(id) { return granted.indexOf(id) !== -1; }

  function save() {
    request('storage.set', { key: STORAGE_KEY, value: book });
  }

  function render() {
    groupsEl.innerHTML = '';
    addGroup.innerHTML = '';
    (book.groups || []).forEach(function (group, gi) {
      var option = document.createElement('option');
      option.value = String(gi);
      option.textContent = group.name;
      addGroup.appendChild(option);

      var box = document.createElement('section');
      box.className = 'tpl-group';

      var head = document.createElement('h3');
      head.textContent = group.name;
      box.appendChild(head);

      group.items.forEach(function (text, ti) {
        var row = document.createElement('div');
        row.className = 'tpl-row';

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'tpl-item';
        btn.textContent = text;
        btn.setAttribute('data-group', String(gi));
        btn.setAttribute('data-index', String(ti));
        btn.addEventListener('click', function () { useTemplate(text); });
        row.appendChild(btn);

        if (editing) {
          var del = document.createElement('button');
          del.type = 'button';
          del.className = 'tpl-del';
          del.textContent = '删除';
          del.setAttribute('data-del-group', String(gi));
          del.setAttribute('data-del-index', String(ti));
          del.addEventListener('click', function (event) {
            event.stopPropagation();
            group.items.splice(ti, 1);
            save();
            render();
            setResult('已删除一条模板');
          });
          row.appendChild(del);
        }

        box.appendChild(row);
      });

      groupsEl.appendChild(box);
    });
    window.__tplBook = JSON.parse(JSON.stringify(book));
  }

  /** 真正写草稿的那一步：append 保留已有内容，用户还能继续改。 */
  function useTemplate(text) {
    if (!has('ui.setDraft')) {
      setResult('缺少 ui.setDraft 权限，写不进输入框');
      return;
    }
    request('ui.setDraft', { text: text, mode: 'append' }, function (result) {
      if (!result.ok) {
        setResult('写入失败：' + String(result.error || 'unknown'));
        return;
      }
      var res = result.result || {};
      setResult('已写进输入框（+' + (res.chars || text.length) + ' 字，' + (res.mode || 'append') + '）');
      if (has('ui.toast')) {
        request('ui.toast', { text: '模板已写进输入框，可继续编辑' });
      }
    });
  }

  function resetDefaults() {
    book = { groups: JSON.parse(JSON.stringify(DEFAULTS)) };
    save();
    render();
    setResult('已恢复默认模板');
  }

  editBtn.addEventListener('click', function () {
    editing = !editing;
    editBtn.textContent = editing ? '退出编辑' : '编辑模板';
    addForm.hidden = !editing;
    render();
  });

  resetBtn.addEventListener('click', resetDefaults);

  addForm.addEventListener('submit', function (event) {
    event.preventDefault();
    var text = String(addText.value || '').trim();
    if (!text) return;
    var gi = Number(addGroup.value || 0);
    if (!book.groups[gi]) book.groups[gi] = { name: '未分组', items: [] };
    book.groups[gi].items.push(text);
    addText.value = '';
    save();
    render();
    setResult('已添加模板');
  });

  window.addEventListener('message', function (event) {
    var msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.version !== VERSION) return;

    switch (msg.type) {
      case 'perch:host:ready': {
        ready = true;
        granted = (msg.payload && msg.payload.grantedPermissions) || [];
        connEl.textContent = '已连接 · ' + granted.length + ' 项权限';
        editBtn.disabled = !has('storage.local');
        resetBtn.disabled = !has('storage.local');
        window.__tplGranted = granted.slice();
        post('perch:plugin:ready', { version: '1.0.0' });
        request('storage.get', { key: STORAGE_KEY }, function (result) {
          var stored = result.ok ? result.result : null;
          book = stored && stored.groups ? stored : { groups: JSON.parse(JSON.stringify(DEFAULTS)) };
          if (!stored) save();
          render();
        });
        break;
      }

      case 'perch:host:config':
        if (msg.payload && msg.payload.config) window.__tplConfig = msg.payload.config;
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
        editBtn.disabled = !has('storage.local');
        resetBtn.disabled = !has('storage.local');
        break;

      case 'perch:host:slot':
        // 槽位点击已由宿主直接打开面板（opens:'panel'），这里只记一笔。
        post('perch:plugin:log', { level: 'info', message: 'slot click', fields: msg.payload || {} });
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
