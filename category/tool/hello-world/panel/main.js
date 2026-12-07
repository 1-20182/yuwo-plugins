/*
 * 示例插件面板逻辑 —— 仅演示 SDK 契约，当前宿主尚未实现，不可运行。
 * 契约见 docs/插件制作规范.md 第 6 节。
 */
(function () {
  'use strict';

  var CHANNEL = 'perch-plugin-sdk';
  var VERSION = 1;
  var greetBtn = document.getElementById('greetBtn');
  var statusEl = document.getElementById('status');
  var hostReady = false;
  var config = { greeting: '你好，鱼窝 👋' };
  var granted = [];

  function toHost(type, payload, withReply) {
    var msg = { channel: CHANNEL, version: VERSION, type: type, payload: payload };
    if (withReply) msg.requestId = 'req-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
    // 沙箱页面使用 '*'；宿主端按来源 frame 校验，不反向信任。
    window.parent.postMessage(msg, '*');
    return msg.requestId;
  }

  function setStatus(text) {
    statusEl.textContent = text;
  }

  // 只接受白名单内的宿主消息，校验 channel/version。
  window.addEventListener('message', function (event) {
    var msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.version !== VERSION) return;

    switch (msg.type) {
      case 'perch:host:ready':
        hostReady = true;
        granted = (msg.payload && msg.payload.grantedPermissions) || [];
        greetBtn.disabled = false;
        greetBtn.textContent = config.greeting;
        setStatus('已连接宿主');
        toHost('perch:plugin:ready', { version: '1.0.0' }, false);
        break;

      case 'perch:host:config':
        if (msg.payload && msg.payload.config) {
          config = Object.assign({}, config, msg.payload.config);
          greetBtn.textContent = config.greeting;
        }
        break;

      case 'perch:host:permission:changed':
        // 权限被撤销时优雅降级：禁用对应能力而非报错崩溃。
        granted = ((msg.payload && msg.payload.permissions) || [])
          .filter(function (p) { return p.granted; })
          .map(function (p) { return p.id; });
        if (granted.indexOf('ui.topbar.status') === -1) {
          greetBtn.disabled = true;
          setStatus('未获顶栏权限，功能已停用');
        }
        break;

      case 'perch:host:action:result': {
        var p = msg.payload || {};
        if (p.ok) {
          setStatus('状态条已更新');
        } else if (p.error === 'PERMISSION_DENIED') {
          setStatus('没有权限：' + (p.capability || '未知能力'));
          greetBtn.disabled = true;
        } else {
          setStatus('请求失败：' + (p.error || 'unknown'));
        }
        break;
      }

      case 'perch:host:shutdown':
        // 给 300ms 做清理，然后等宿主销毁沙箱。
        setStatus('正在退出…');
        break;

      default:
        // 未知 type 直接丢弃。
        break;
    }
  });

  greetBtn.addEventListener('click', function () {
    if (!hostReady || greetBtn.disabled) return;
    if (granted.indexOf('ui.topbar.status') === -1) {
      setStatus('缺少 ui.topbar.status 权限');
      return;
    }
    setStatus('请求中…');
    var id = toHost('perch:plugin:request', {
      capability: 'ui.updateStatus',
      params: { text: config.greeting }
    }, true);
    // 5s 超时保护；真实 SDK 会统一处理，这里显式演示。
    setTimeout(function () {
      if (statusEl.textContent === '请求中…') setStatus('请求超时，请重试');
    }, 5000);
    void id;
  });
})();
