(function () {
  "use strict";
  if (!("HTMLDialogElement" in window) || !HTMLDialogElement.prototype.showModal) return;
  let active = null;
  const focusable = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  function anotherSurfaceOpen(dialog) {
    const menu = document.querySelector("[data-site-menu]");
    return Boolean(active || menu?.open || [...document.querySelectorAll('dialog[open], [role="dialog"]')]
      .some(function (element) { return element !== dialog && element.getClientRects().length > 0; }));
  }
  function modifiedClick(event) {
    return event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || (event.button != null && event.button !== 0);
  }
  // Observe gestures without cancelling pointerdown: text selection and native
  // touch/rail scrolling remain available. A drag must never become an opening.
  function pointerIntent(surface) {
    const track = surface.closest("[data-rail-track]");
    let press = null, dragged = false;
    surface.addEventListener("pointerdown", function (event) {
      if (event.isPrimary === false || event.button > 0) return;
      press = { x: event.clientX, y: event.clientY, rail: track?.scrollLeft || 0, pageY: window.scrollY };
      dragged = false;
    }, { passive: true });
    surface.addEventListener("pointermove", function (event) {
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 8) dragged = true;
    }, { passive: true });
    surface.addEventListener("pointercancel", function () { dragged = true; press = null; }, { passive: true });
    surface.addEventListener("dragstart", function () { dragged = true; });
    return function (event) {
      if (event.detail === 0) return false; // Native keyboard/programmatic click.
      const scrolled = press && (Math.abs((track?.scrollLeft || 0) - press.rail) > 5 || Math.abs(window.scrollY - press.pageY) > 5);
      press = null;
      return dragged || scrolled || Boolean(window.getSelection()?.toString().trim());
    };
  }
  function revealDialogFocus(dialog, control) {
    const viewport = dialog.getBoundingClientRect();
    const bounds = control.getBoundingClientRect();
    const top = viewport.top + dialog.clientTop + 8;
    const bottom = viewport.top + dialog.clientTop + dialog.clientHeight - 8;
    const delta = bounds.top < top ? bounds.top - top : bounds.bottom > bottom ? bounds.bottom - bottom : 0;
    // Only this scroll container moves; preventScroll still protects the page/rail.
    if (delta) dialog.scrollTo({ top: dialog.scrollTop + delta, behavior: "instant" });
  }
  // One lifecycle for project galleries and editorial details. showModal supplies
  // an inert background and native Escape; body and rail scroll are restored.
  function prepareDialog(dialog) {
    const close = dialog.querySelector("[data-gallery-close]");
    const title = document.getElementById(dialog.getAttribute("aria-labelledby"));
    if (!close || !title || dialog.querySelectorAll("h3").length !== 1) return null;
    let restored = null;
    close.addEventListener("click", function () { dialog.close(); });
    dialog.addEventListener("keydown", function (event) {
      if (event.key !== "Tab") return;
      const controls = [...dialog.querySelectorAll(focusable)].filter(function (element) { return element.getClientRects().length > 0; });
      const first = controls[0], last = controls[controls.length - 1];
      if (first && last && ((event.shiftKey && document.activeElement === first) || (!event.shiftKey && document.activeElement === last))) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus({ preventScroll: true });
        revealDialogFocus(dialog, event.shiftKey ? last : first);
      }
    });
    dialog.addEventListener("close", function () {
      if (active !== dialog || !restored) return;
      const previous = restored;
      restored = null;
      active = null;
      previous.release?.();
      document.body.style.overflow = previous.overflow;
      previous.trigger.focus({ preventScroll: true });
      if (previous.track) previous.track.scrollLeft = previous.railX;
      window.scrollTo({ top: previous.y, left: previous.x, behavior: "instant" });
    });
    return function (trigger, mount, release) {
      if (anotherSurfaceOpen(dialog)) return false;
      const track = trigger.closest("[data-rail-track]");
      restored = { trigger: trigger, track: track, railX: track?.scrollLeft || 0, x: window.scrollX, y: window.scrollY, overflow: document.body.style.overflow, release: release };
      mount();
      try { dialog.showModal(); }
      catch (_) { release?.(); restored = null; return false; }
      active = dialog;
      document.body.style.overflow = "hidden";
      close.focus({ preventScroll: true });
      return true;
    };
  }
  const publicImage = /^\/assets\/images\/projects-46\/[a-z0-9-]+-(?:768|1440|2560)\.webp$/;
  function validView(view) {
    const image = view.querySelector("img");
    return image && image.alt && publicImage.test(image.dataset.gallerySrc || "") &&
      publicImage.test(view.dataset.galleryLarge || "") &&
      (image.dataset.gallerySrcset || "").split(",").length === 3 &&
      image.dataset.gallerySrcset.split(",").every(function (part) {
        const match = part.trim().match(/^(\S+) (768|1440|2560)w$/);
        return match && publicImage.test(match[1]) && match[1].endsWith("-" + match[2] + ".webp");
      });
  }
  document.querySelectorAll("[data-project-dialog]").forEach(function (dialog) {
    const id = dialog.dataset.projectDialog;
    if (!/^[a-z0-9-]+$/.test(id)) return;
    const trigger = document.querySelector('[data-project-trigger="' + id + '"]');
    const fallback = document.querySelector('[data-project-fallback="' + id + '"]');
    const views = [...dialog.querySelectorAll("[data-gallery-view]")];
    const status = dialog.querySelector("[data-gallery-status]");
    const previous = dialog.querySelector("[data-gallery-previous]");
    const next = dialog.querySelector("[data-gallery-next]");
    const large = dialog.querySelector("[data-gallery-large-link]");
    if (!trigger || !fallback || views.length < 2 || !status || !previous || !next || !large || !views.every(validView)) return;
    const open = prepareDialog(dialog);
    if (!open) return;
    let index = 0;
    function show(nextIndex) {
      index = (nextIndex + views.length) % views.length;
      views.forEach(function (view, i) {
        view.hidden = i !== index;
        if (i !== index) return;
        const image = view.querySelector("img");
        if (!image.hasAttribute("src")) {
          image.srcset = image.dataset.gallerySrcset;
          image.src = image.dataset.gallerySrc;
        }
      });
      large.href = views[index].dataset.galleryLarge;
      status.textContent = "Immagine " + (index + 1) + " di " + views.length;
    }
    const dragged = pointerIntent(trigger);
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.addEventListener("click", function (event) {
      if (modifiedClick(event)) return;
      if (dragged(event)) { event.preventDefault(); return; }
      if (open(trigger, function () { show(Number(trigger.dataset.firstView) || 0); })) event.preventDefault();
      else fallback.hidden = false;
    });
    previous.addEventListener("click", function () { show(index - 1); });
    next.addEventListener("click", function () { show(index + 1); });
    dialog.addEventListener("keydown", function (event) {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (event.target.closest('input, textarea, select, [contenteditable="true"]')) return;
      event.preventDefault();
      show(index + (event.key === "ArrowRight" ? 1 : -1));
    });
    fallback.hidden = true;
  });
  // A local fragment only. No storage, identifiers or contact details in links.
  const showcase = document.querySelector('[data-sx-work]');
  if (showcase) {
    const picker = showcase.querySelector('[data-sx-pick]');
    const buttons = [...(picker?.querySelectorAll('button') || [])];
    const stories = [...showcase.querySelectorAll('[data-sx-story]')];
    const selectStory = id => {
      if (!stories.some(story => story.id === id)) return;
      for (const story of stories) story.hidden = story.id !== id;
      for (const button of buttons) button.setAttribute('aria-pressed',String(button.getAttribute('aria-controls') === id));
    };
    if (picker && stories.length === buttons.length && buttons.every(b=>stories.some(s=>s.id===b.getAttribute('aria-controls')))) {
      for (const button of buttons) button.addEventListener('click', () => {
        const id = button.getAttribute('aria-controls');
        selectStory(id);
        if (/^#(?:caso-|progetto-)/.test(location.hash)) {
          try { history.replaceState(history.state, '', '#' + id); } catch { /* Optional fragment sync. */ }
        }
      });
      selectStory(stories[0].id);
      picker.hidden=false;
    }
    function followStory() {
      const fragment = location.hash.slice(1);
      const story = stories.find(s=>s.id===fragment || s.id.replace('caso-','progetto-')===fragment);
      if (!story) return;
      selectStory(story.id);
      if (fragment.startsWith('progetto-') && !document.querySelector('dialog[open]')) {
        const open = story.querySelector('[data-project-trigger][aria-haspopup="dialog"]');
        if (open) { story.scrollIntoView({block:'center',behavior:'instant'}); open.click(); return; }
      }
      if(fragment===story.id) (picker && !picker.hidden ? picker : story).scrollIntoView({block:'start',behavior:'instant'});
    }
    window.addEventListener('hashchange',followStory);
    window.addEventListener('DOMContentLoaded',followStory,{once:true});
    document.addEventListener('click', e=>{
      const a = e.target.closest('a[href^="#caso-"]');
      if(!a || modifiedClick(e))return;
      selectStory(a.hash.slice(1));
    });
  }
  // Release the dialog before returning to the form, after the previous focus has been restored.
  document.addEventListener('click', e=>{
    if(e.defaultPrevented || modifiedClick(e))return;
    const link=e.target.closest('dialog[open] a[href]');
    if(!link)return;
    const url=new URL(link.href,location.href);
    if(url.origin!==location.origin || url.pathname.replace(/\/$/,'')!==location.pathname.replace(/\/$/,'') || !['#demo-form','#contatti'].includes(url.hash))return;
    const target=document.getElementById(url.hash.slice(1)), modal=link.closest('dialog');
    if(!target||!modal)return;
    e.preventDefault();
    modal.addEventListener('close', ()=>{
      try { history.replaceState(history.state, '', url.hash); } catch { /* Focus still works without history. */ }
      target.tabIndex=-1;
      target.focus({preventScroll:true});
      target.scrollIntoView({block:'start'});
    },{once:true});
    modal.close();
  });

  const detailDialog = document.querySelector("[data-detail-dialog]");
  if (!detailDialog) return;
  const detailBody = detailDialog.querySelector("[data-detail-dialog-body]");
  const detailTitle = document.getElementById(detailDialog.getAttribute("aria-labelledby"));
  const openDetail = prepareDialog(detailDialog);
  if (!detailBody || !detailTitle || !openDetail) return;
  document.querySelectorAll("details[data-card-detail]").forEach(function (fallback) {
    const trigger = fallback.querySelector("summary[data-detail-trigger]");
    const content = fallback.querySelector("[data-detail-content]");
    const title = fallback.querySelector("[data-detail-title]");
    if (!/^detail-[a-z0-9-]+$/.test(fallback.id) || document.querySelectorAll('[id="' + fallback.id + '"]').length !== 1 ||
        !trigger || !content || !title?.textContent.trim()) return;
    const card = fallback.closest(".visual-card__inner, .card, .editorial-card, .hero-editorial-note");
    if (!card || card.closest("a[href], [data-card-navigation]") || card.querySelectorAll("details[data-card-detail]").length !== 1 ||
        [...card.querySelectorAll("a[href], button, input, select, textarea, summary, [tabindex]")].some(function (element) { return !fallback.contains(element); })) return;
    const dragged = pointerIntent(card);
    function openFromCard() {
      const nextSibling = content.nextSibling;
      return openDetail(trigger, function () {
        detailTitle.textContent = title.textContent;
        detailBody.append(content);
      }, function () { fallback.insertBefore(content, nextSibling); });
    }
    trigger.setAttribute("role", "button");
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-controls", detailDialog.id);
    trigger.addEventListener("click", function (event) {
      if (modifiedClick(event)) return;
      if (dragged(event)) { event.preventDefault(); return; }
      if (openFromCard()) event.preventDefault();
      // A failure to show the native dialog leaves the readable details fallback.
    });
    trigger.addEventListener("keydown", function (event) {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      if (event.repeat || modifiedClick(event)) return;
      if (!openFromCard() && !anotherSurfaceOpen(detailDialog)) fallback.open = !fallback.open;
    });
    card.addEventListener("click", function (event) {
      if (fallback.contains(event.target) || modifiedClick(event) || dragged(event) || anotherSurfaceOpen(detailDialog)) return;
      if (event.target.closest('a[href], button, input, select, textarea, summary, [contenteditable="true"]')) return;
      if (!openFromCard()) fallback.open = true;
    });
    // Only advertise a full interactive surface after all bindings succeed.
    card.setAttribute("data-card-interactive", "detail");
  });
})();
