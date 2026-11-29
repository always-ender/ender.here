/* TwinFlags page runtime: renders the page template once, then updates only the bound parts on state changes. */
(function () {
  'use strict';
  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;
  var SVGNS = 'http://www.w3.org/2000/svg';

  function lookup(path, scope) {
    path = path.trim();
    if (path === 'true') return true;
    if (path === 'false') return false;
    if (/^-?\d+(\.\d+)?$/.test(path)) return Number(path);
    var parts = path.split('.'), v = scope;
    for (var i = 0; i < parts.length; i++) {
      if (v == null) return undefined;
      v = v[parts[i]];
    }
    return v;
  }
  function single(str) {
    var m = str.match(/^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/);
    return m ? m[1] : null;
  }
  function interp(str, scope) {
    return str.replace(HOLE, function (_, p) {
      var v = lookup(p, scope);
      return v == null ? '' : String(v);
    });
  }

  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.setState = function (patch) {
    var p = typeof patch === 'function' ? patch(this.state, this.props) : patch;
    for (var k in p) this.state[k] = p[k];
    if (this.__update) this.__schedule();
  };
  DCLogic.prototype.forceUpdate = function () { if (this.__update) this.__schedule(); };
  window.DCLogic = DCLogic;

  function build(tplRoot, mount, comp) {
    var root = {};
    var bindings = [];

    function renderChildren(src, parent, scope, list, inSvg) {
      for (var n = src.firstChild; n; n = n.nextSibling) renderNode(n, parent, scope, list, inSvg);
    }

    function renderNode(n, parent, scope, list, inSvg) {
      if (n.nodeType === 3) {
        var t = document.createTextNode('');
        if (HOLE.test(n.nodeValue)) {
          HOLE.lastIndex = 0;
          var src = n.nodeValue;
          var b = function () { var v = interp(src, scope); if (t.nodeValue !== v) t.nodeValue = v; };
          b(); list.push(b);
        } else { t.nodeValue = n.nodeValue; }
        HOLE.lastIndex = 0;
        parent.appendChild(t);
        return;
      }
      if (n.nodeType !== 1) return;
      var tag = n.tagName.toLowerCase();

      if (tag === 'sc-for') {
        var listPath = single(n.getAttribute('list') || '');
        var as = n.getAttribute('as') || 'item';
        var start = document.createComment('for'), end = document.createComment('/for');
        parent.appendChild(start); parent.appendChild(end);
        var items = [];
        var rebuild = function () {
          var arr = lookup(listPath, scope) || [];
          if (arr.length === items.length) {
            for (var i = 0; i < arr.length; i++) {
              items[i].scope[as] = arr[i];
              items[i].binds.forEach(function (f) { f(); });
            }
            return;
          }
          items.forEach(function (it) { it.nodes.forEach(function (x) { x.parentNode && x.parentNode.removeChild(x); }); });
          items = [];
          for (var j = 0; j < arr.length; j++) {
            var s = Object.create(scope); s[as] = arr[j]; s.$index = j;
            var frag = document.createDocumentFragment(), binds = [];
            renderChildren(n, frag, s, binds, inSvg);
            var nodes = Array.prototype.slice.call(frag.childNodes);
            end.parentNode.insertBefore(frag, end);
            items.push({ scope: s, binds: binds, nodes: nodes });
          }
        };
        rebuild(); list.push(rebuild);
        return;
      }

      if (tag === 'sc-if') {
        var vp = single(n.getAttribute('value') || '');
        var a = document.createComment('if'), z = document.createComment('/if');
        parent.appendChild(a); parent.appendChild(z);
        var shown = null, ifBinds = [], ifNodes = [];
        var upd = function () {
          var on = !!lookup(vp, scope);
          if (on === shown) { if (on) ifBinds.forEach(function (f) { f(); }); return; }
          shown = on;
          ifNodes.forEach(function (x) { x.parentNode && x.parentNode.removeChild(x); });
          ifNodes = []; ifBinds = [];
          if (on) {
            var frag = document.createDocumentFragment();
            renderChildren(n, frag, scope, ifBinds, inSvg);
            ifNodes = Array.prototype.slice.call(frag.childNodes);
            z.parentNode.insertBefore(frag, z);
          }
        };
        upd(); list.push(upd);
        return;
      }

      var svg = inSvg || tag === 'svg';
      var el = svg ? document.createElementNS(SVGNS, n.tagName) : document.createElement(tag);
      for (var i = 0; i < n.attributes.length; i++) {
        (function (attr) {
          var name = attr.name, val = attr.value;
          if (/^on[a-z]+$/.test(name) && single(val)) {
            var p = single(val);
            el.addEventListener(name.slice(2), function (e) {
              var fn = lookup(p, scope); if (typeof fn === 'function') fn(e);
            });
            return;
          }
          if (val.indexOf('{{') !== -1) {
            var f = function () {
              var sp = single(val), v = sp ? lookup(sp, scope) : interp(val, scope);
              v = v == null ? '' : String(v);
              if (el.getAttribute(name) !== v) el.setAttribute(name, v);
            };
            f(); list.push(f);
          } else {
            el.setAttribute(name, val);
          }
        })(n.attributes[i]);
      }
      renderChildren(n, el, scope, list, svg);
      parent.appendChild(el);
    }

    function refresh() {
      var vals = comp.renderVals() || {};
      for (var k in vals) root[k] = vals[k];
    }
    refresh();
    var frag = document.createDocumentFragment();
    renderChildren(tplRoot, frag, root, bindings, false);
    mount.textContent = '';
    mount.appendChild(frag);
    mount.removeAttribute('data-pre');

    var pending = false;
    comp.__update = function () { refresh(); bindings.forEach(function (f) { f(); }); };
    comp.__schedule = function () {
      if (pending) return; pending = true;
      requestAnimationFrame(function () { pending = false; comp.__update(); });
    };
    if (comp.componentDidMount) comp.componentDidMount();
  }

  function revealOnce() {
    var els = document.querySelectorAll('.tf-rv, .mw-rv, .ep-rv');
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      for (var i = 0; i < els.length; i++) els[i].classList.add('rv-in');
      document.documentElement.classList.add('rv-js');
      return;
    }
    var st = document.createElement('style');
    st.textContent = '.rv-js .tf-rv,.rv-js .mw-rv,.rv-js .ep-rv{animation:none !important;opacity:0;filter:blur(12px);transform:translateY(24px);transition:opacity .8s cubic-bezier(.2,.7,.2,1),filter .8s cubic-bezier(.2,.7,.2,1),transform .8s cubic-bezier(.2,.7,.2,1)}' +
      '.rv-js .tf-rv.rv-in,.rv-js .mw-rv.rv-in,.rv-js .ep-rv.rv-in{opacity:1;filter:none;transform:none}';
    document.head.appendChild(st);
    document.documentElement.classList.add('rv-js');
    var pending = Array.prototype.slice.call(els), ticking = false;
    function check() {
      ticking = false;
      var vh = window.innerHeight || document.documentElement.clientHeight;
      pending = pending.filter(function (el) {
        var r = el.getBoundingClientRect();
        if (r.top < vh * 0.92) { el.classList.add('rv-in'); return false; }
        return true;
      });
      if (!pending.length) {
        window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll);
        clearInterval(timer);
      }
    }
    function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(check); } }
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    var timer = setInterval(check, 400);
    check();
  }

  document.addEventListener('DOMContentLoaded', function () {
    var tpl = document.getElementById('page');
    var mount = document.getElementById('app');
    var C = window.Component;
    var comp = new C({});
    mount.innerHTML = '';
    build(tpl.content, mount, comp);
    revealOnce();
    if (location.hash) {
      var t = document.getElementById(location.hash.slice(1));
      if (t) setTimeout(function () { t.scrollIntoView(); }, 50);
    }
  });
})();
