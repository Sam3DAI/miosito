import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const leadHelperCode = fs.readFileSync(path.join(root, "js", "netlify-lead-form.js"), "utf8");
const attributionCode = fs.readFileSync(path.join(root, "js", "ad-attribution-consent.js"), "utf8");
const contactPageCode = fs.readFileSync(path.join(root, "js", "contattaci.js"), "utf8");
const configuratorPageCode = fs.readFileSync(path.join(root, "js", "configuratori-3d-2d.js"), "utf8");
const servicePageCode = fs.readFileSync(path.join(root, "js", "service-demo-form.js"), "utf8");
// Independent identities from FORM_CONTRACT; not imported from implementation data.
const serviceProfiles = [
  ["ecommerce", "demo-configuratori-ecommerce", "ecommerce_page", "Configuratore e-commerce"],
  ["cpq", "demo-cpq-portali", "cpq_portali_page", "CPQ e portali commerciali"],
  ["planner", "demo-planner-arredamento", "planner_arredamento_page", "Planner e configuratore per arredamento"],
  ["automation", "demo-automazioni-ai", "automazioni_ai_page", "Automazioni AI per processi commerciali"]
].map(([key, formName, leadSource, service]) => Object.freeze({
  key, formName, leadSource, services: [service], serviceDemo: true,
  pii: { name: "SERVICE_NAME_SENTINEL", email: "service-pii@example.test", website: "https://reference.example.test", project_type: service, message: "SERVICE_MESSAGE_SENTINEL" }
}));

const profiles = Object.freeze([
  ...serviceProfiles,
  Object.freeze({
    key: "contact",
    formName: "contact-main",
    leadSource: "contattaci_page",
    services: ["Configuratore 2D/3D", "Automazioni AI"],
    pii: Object.freeze({
      name: "CONTACT_NAME_SENTINEL",
      email: "contact-pii@example.test",
      phone: "+39 000 111 222",
      message: "CONTACT_MESSAGE_SENTINEL"
    })
  }),
  Object.freeze({
    key: "configurator",
    formName: "mini-demo-configuratori",
    leadSource: "configuratori_3d",
    services: ["Configuratori Web 2D/3D"],
    pii: Object.freeze({
      name: "CONFIGURATOR_NAME_SENTINEL",
      email: "configurator-pii@example.test",
      website: "https://private-reference.example.test",
      project_type: "Configuratore CPQ",
      message: "CONFIGURATOR_MESSAGE_SENTINEL"
    })
  })
]);

class FakeStorage {
  constructor(initial = {}) {
    this.values = new Map(Object.entries(initial).map(([key, value]) => [String(key), String(value)]));
  }

  getItem(key) {
    return this.values.has(String(key)) ? this.values.get(String(key)) : null;
  }

  setItem(key, value) {
    this.values.set(String(key), String(value));
  }

  removeItem(key) {
    this.values.delete(String(key));
  }

  clear() {
    this.values.clear();
  }
}

class FakeClassList {
  constructor() {
    this.tokens = new Set();
  }

  add(...tokens) {
    tokens.forEach((token) => this.tokens.add(token));
  }

  remove(...tokens) {
    tokens.forEach((token) => this.tokens.delete(token));
  }

  contains(token) {
    return this.tokens.has(token);
  }

  toggle(token, force) {
    const enabled = force === undefined ? !this.tokens.has(token) : Boolean(force);
    if (enabled) this.tokens.add(token);
    else this.tokens.delete(token);
    return enabled;
  }
}

class FakeElement {
  constructor(tagName = "div", ownerDocument = null) {
    this.tagName = tagName.toUpperCase();
    this.ownerDocument = ownerDocument;
    this.attributes = new Map();
    this.listeners = new Map();
    this.children = [];
    this.classList = new FakeClassList();
    this.dataset = {};
    this.style = {};
    this.hidden = false;
    this.disabled = false;
    this.required = false;
    this.checked = false;
    this.defaultChecked = false;
    this.value = "";
    this.defaultValue = "";
    this.name = "";
    this.type = "";
    this.id = "";
    this.textContent = "";
    this.innerHTML = "";
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  emit(type, overrides = {}) {
    const event = {
      type,
      target: this,
      key: "",
      shiftKey: false,
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() {},
      ...overrides
    };
    const returns = (this.listeners.get(type) || []).map((listener) => listener(event));
    return { event, promise: Promise.all(returns.map((value) => Promise.resolve(value))) };
  }

  setAttribute(name, value = "") {
    const normalized = String(name);
    const stringValue = String(value);
    this.attributes.set(normalized, stringValue);
    if (normalized === "disabled") this.disabled = true;
    if (normalized === "hidden") this.hidden = true;
    if (normalized === "required") this.required = true;
    if (normalized === "name") this.name = stringValue;
    if (normalized === "id") this.id = stringValue;
    if (normalized.startsWith("data-")) {
      const key = normalized.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      this.dataset[key] = stringValue;
    }
  }

  getAttribute(name) {
    return this.attributes.has(String(name)) ? this.attributes.get(String(name)) : null;
  }

  hasAttribute(name) {
    return this.attributes.has(String(name));
  }

  removeAttribute(name) {
    const normalized = String(name);
    this.attributes.delete(normalized);
    if (normalized === "disabled") this.disabled = false;
    if (normalized === "hidden") this.hidden = false;
    if (normalized === "required") this.required = false;
    if (normalized.startsWith("data-")) {
      const key = normalized.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      delete this.dataset[key];
    }
  }

  appendChild(child) {
    child.ownerDocument ||= this.ownerDocument;
    this.children.push(child);
    return child;
  }

  append(...children) {
    children.forEach((child) => this.appendChild(child));
  }

  prepend(child) {
    child.ownerDocument ||= this.ownerDocument;
    this.children.unshift(child);
  }

  after() {}

  querySelector() {
    return null;
  }

  querySelectorAll() {
    return [];
  }

  contains(element) {
    return element === this || this.children.some((child) => child.contains?.(element));
  }

  focus(options) {
    this.focusCalls ||= [];
    this.focusCalls.push(options);
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }

  getBoundingClientRect() {
    return this.rect || (this.tagName === 'HEADER' ? { top: 0, bottom: 77 } : { top: 200, bottom: 240 });
  }

  blur() {
    if (this.ownerDocument?.activeElement === this) this.ownerDocument.activeElement = this.ownerDocument.body;
  }

  getClientRects() {
    return [{}];
  }
}

class FakeHTMLFormElement extends FakeElement {
  constructor(ownerDocument) {
    super("form", ownerDocument);
    this.controls = [];
    this.noValidate = false;
    this.resetCount = 0;
  }

  addControl(control) {
    control.ownerDocument = this.ownerDocument;
    this.controls.push(control);
    this.children.push(control);
    this.ownerDocument?.register(control);
    return control;
  }

  prepend(control) {
    control.ownerDocument = this.ownerDocument;
    this.controls.unshift(control);
    this.children.unshift(control);
    this.ownerDocument?.register(control);
  }

  querySelector(selector) {
    if (selector === '[data-offline-ads-consent]') return this.offlineDisclosure || null;
    if (selector === 'input[type="hidden"][name="lead_id"]') {
      return this.controls.find((control) => control.type === "hidden" && control.name === "lead_id") || null;
    }
    if (selector === '[type="submit"]') {
      return this.controls.find((control) => control.type === "submit") || null;
    }
    const named = selector.match(/^\[name="([^"]+)"\]$/);
    if (named) return this.controls.find((control) => control.name === named[1]) || null;
    return null;
  }

  querySelectorAll(selector) {
    if (selector === 'input[type="checkbox"][name="services[]"]') {
      return this.controls.filter((control) => control.type === "checkbox" && control.name === "services[]");
    }
    if (selector === 'input[name="services[]"]:checked') {
      return this.controls.filter((control) => control.name === "services[]" && control.checked);
    }
    return [];
  }

  reset() {
    this.resetCount += 1;
    for (const control of this.controls) {
      if (control.type === "checkbox" || control.type === "radio") control.checked = control.defaultChecked;
      else control.value = control.defaultValue;
    }
  }
}

class FakeFormData {
  constructor(form) {
    this.entries = [];
    for (const control of form.controls) {
      if (!control.name || control.disabled || ["submit", "button", "reset", "file"].includes(control.type)) continue;
      if (["checkbox", "radio"].includes(control.type) && !control.checked) continue;
      if (control.multiple && Array.isArray(control.selectedValues)) {
        control.selectedValues.forEach((value) => this.append(control.name, value));
      } else {
        this.append(control.name, control.value);
      }
    }
  }

  append(key, value) {
    this.entries.push([String(key), String(value)]);
  }

  set(key, value) {
    this.delete(key);
    this.append(key, value);
  }

  delete(key) {
    this.entries = this.entries.filter(([entryKey]) => entryKey !== String(key));
  }

  forEach(callback) {
    this.entries.forEach(([key, value]) => callback(value, key, this));
  }
}

class FakeDocument {
  constructor() {
    this.elementsById = new Map();
    this.forms = [];
    this.listeners = new Map();
    this.selectorMap = new Map();
    this.documentElement = new FakeElement("html", this);
    this.body = new FakeElement("body", this);
    this.head = new FakeElement("head", this);
    this.activeElement = this.body;
  }

  register(element) {
    element.ownerDocument = this;
    if (element.id) this.elementsById.set(element.id, element);
    if (element instanceof FakeHTMLFormElement && !this.forms.includes(element)) this.forms.push(element);
    return element;
  }

  addEventListener(type, listener) {
    const listeners = this.listeners.get(type) || [];
    listeners.push(listener);
    this.listeners.set(type, listeners);
  }

  fire(type) {
    return (this.listeners.get(type) || []).map((listener) => listener({ type, target: this }));
  }

  getElementById(id) {
    return this.elementsById.get(String(id)) || null;
  }

  querySelector(selector) {
    return this.selectorMap.get(selector) || null;
  }

  querySelectorAll(selector) {
    const clickId = selector.match(/^input\[type="hidden"\]\[name="(gclid|gbraid|wbraid)"\]$/);
    if (clickId) {
      return this.forms.flatMap((form) => form.controls.filter((control) => control.type === "hidden" && control.name === clickId[1]));
    }
    return [];
  }

  createElement(tagName) {
    return new FakeElement(tagName, this);
  }

  contains(element) {
    return Boolean(element?.ownerDocument === this);
  }
}

function makeControl(document, { tag = "input", id = "", name = "", type = "text", value = "", checked = false } = {}) {
  const control = new FakeElement(tag, document);
  control.id = id;
  control.name = name;
  control.type = type;
  control.value = String(value);
  control.defaultValue = String(value);
  control.checked = Boolean(checked);
  control.defaultChecked = Boolean(checked);
  document.register(control);
  return control;
}

function addControl(form, options) {
  return form.addControl(makeControl(form.ownerDocument, options));
}

function makeRuntimeForm(document, profile) {
  const form = document.register(new FakeHTMLFormElement(document));
  form.id = profile.key === "contact" ? "contact-form" : "mini-form";
  form.setAttribute("name", profile.formName);
  document.register(form);

  addControl(form, { name: "form-name", type: "hidden", value: profile.formName });
  addControl(form, { name: "lead_source", type: "hidden", value: profile.leadSource });
  const leadId = addControl(form, { name: "lead_id", type: "hidden", value: "" });
  const clickFields = Object.fromEntries(["gclid", "gbraid", "wbraid", "ads_offline_consent"].map((name) => {
    const control = addControl(form, { name, type: "hidden", value: "" });
    control.disabled = true;
    return [name, control];
  }));
  const offlineChoice = addControl(form, { type: "checkbox", id: "ads-offline-choice" });
  offlineChoice.disabled = true;
  const offlineDisclosure = new FakeElement("div", document);
  offlineDisclosure.hidden = true;
  offlineDisclosure.querySelector = (selector) => selector === '[data-offline-ads-choice]' ? offlineChoice : null;
  form.offlineDisclosure = offlineDisclosure;
  addControl(form, { name: "_honey", type: "text", value: "" });

  for (const [name, value] of Object.entries(profile.pii)) {
    const tag = name === "message" ? "textarea" : (name === "project_type" ? "select" : "input");
    addControl(form, { tag, name, type: tag === "input" ? "text" : tag, value });
  }

  profile.services.forEach((value, index) => {
    if (profile.key === "contact") addControl(form, { name: "services[]", type: "checkbox", value, checked: index < 2 });
    else addControl(form, { name: "services[]", type: "hidden", value });
  });
  const privacy = addControl(form, { name: "privacy", type: "checkbox", value: "on", checked: false });
  // A user's explicit click, distinct from the task36 unchecked HTML default.
  privacy.checked = true;
  const submitButton = addControl(form, { tag: "button", type: "submit" });
  const statusElement = makeControl(document, { tag: "p", id: `${profile.key}-status` });
  return { form, leadId, clickFields, offlineChoice, offlineDisclosure, submitButton, statusElement };
}

function nextUuidFactory() {
  let counter = 0;
  return () => {
    counter += 1;
    return `00000000-0000-4000-8000-${counter.toString(16).padStart(12, "0")}`;
  };
}

function createRuntimeEnvironment(profile, { fetchImpl, onLine = true, search = "", sessionStorage = new FakeStorage() } = {}) {
  const document = new FakeDocument();
  const runtimeForm = makeRuntimeForm(document, profile);
  const localStorage = new FakeStorage();
  const fetchCalls = [];
  const successCalls = [];
  const errorCalls = [];
  const hookCalls = { persist: 0, clear: 0 };
  const windowEvents = new EventTarget();

  const window = {
    document,
    navigator: { onLine, userAgent: "node-runtime-test" },
    sessionStorage,
    localStorage,
    location: { search, pathname: "/", href: `https://local.invalid/${search}` },
    crypto: { randomUUID: nextUuidFactory() },
    addEventListener: windowEvents.addEventListener.bind(windowEvents),
    dispatchEvent: windowEvents.dispatchEvent.bind(windowEvents),
    dataLayer: [],
    fetch: (...args) => {
      assert.equal(args[0], "/", "runtime test blocks every non-local submission target");
      fetchCalls.push({ url: args[0], options: args[1] });
      return (fetchImpl || (async () => ({ ok: true, status: 200 })))(...args);
    },
    __analyticsConsentGranted: false,
    __gaConsentGranted: false,
    __adsConsentGranted: false,
    __persistAdParams() { hookCalls.persist += 1; },
    __clearAdParams() { hookCalls.clear += 1; }
  };
  window.window = window;

  const context = vm.createContext({
    window,
    document,
    navigator: window.navigator,
    location: window.location,
    sessionStorage,
    localStorage,
    HTMLFormElement: FakeHTMLFormElement,
    FormData: FakeFormData,
    URL,
    URLSearchParams,
    Event,
    Uint8Array,
    console,
    setTimeout,
    clearTimeout
  });
  vm.runInContext(leadHelperCode, context, { filename: "js/netlify-lead-form.js" });

  function bind(validate = () => true) {
    window.SolveXNetlifyLead.bind({
      form: runtimeForm.form,
      formName: profile.formName,
      leadSource: profile.leadSource,
      validate,
      statusElement: runtimeForm.statusElement,
      onSuccess: (details) => successCalls.push(details),
      onError: (details) => errorCalls.push(details)
    });
  }

  return {
    profile,
    document,
    window,
    context,
    sessionStorage,
    localStorage,
    fetchCalls,
    successCalls,
    errorCalls,
    hookCalls,
    ...runtimeForm,
    bind,
    evaluateAttribution() {
      vm.runInContext(attributionCode, context, { filename: "js/ad-attribution-consent.js" });
    }
  };
}

function parseRequestBody(call) {
  return new URLSearchParams(call.options.body);
}

// Integrate the form helper with the consent runtime using synthetic fetch responses.
function attachConsent50(env) {
  const scripts=[];
  env.document.currentScript={dataset:{measurementMode:'gtm-verified',ga4Id:'G-VW0JHKW0ZW',adsId:'AW-17512988470',gtmId:'GTM-MBBDZZFT'}};
  env.document.selectorMap.set('script[src="/js/consent-basic50.js"][data-measurement-mode="gtm-verified"][data-ga4-id]',env.document.currentScript);
  env.document.cookie='';
  env.document.head={appendChild(script){scripts.push(script);}};
  env.window.location.hostname='fixture.invalid';
  env.window.gtag=function(){env.window.dataLayer.push(arguments);};
  vm.runInContext(fs.readFileSync(path.join(root,'js/consent-basic50.js'),'utf8'),env.context,{filename:'js/consent-basic50.js'});
  return scripts;
}

for(const profile of profiles) {
  test(`${profile.formName}: a 2xx before consent preserves delivery without queuing telemetry`, async () => {
    const env = createRuntimeEnvironment(profile);
    const scripts = attachConsent50(env);
    env.bind();
    await env.form.emit('submit').promise;
    assert.equal(scripts.length, 0);
    assert.equal(formPostAcceptedEvents(env).length, 0);
    assertNoLeadConversion(env);
    env.window.SolveXConsent50.apply({ analytics: true, ads: true });
    assert.equal(scripts.length, 1);
    assert.equal(formPostAcceptedEvents(env).length, 0);
    assertNoLeadConversion(env);
    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.successCalls.length, 1);
    assert.equal(env.form.dataset.deliveryState, 'SUCCEEDED');
  });
  test(`50 ${profile.formName}: error and pending double click never create a retrospective conversion`,async()=>{
    const response=deferred();const env=createRuntimeEnvironment(profile,{fetchImpl:()=>response.promise});const scripts=attachConsent50(env);env.bind();
    const first=env.form.emit('submit');await env.form.emit('submit').promise;assert.equal(env.fetchCalls.length,1);
    env.window.SolveXConsent50.apply({analytics:true,ads:false});response.resolve({ok:false,status:500});await first.promise;
    assert.equal(scripts.length, 1);
    assert.equal(formPostAcceptedEvents(env).length, 0);
    assert.equal(formErrorEvents(env).length, 0);
    assertNoLeadConversion(env);
    assert.equal(env.form.resetCount, 0);
    assert.equal(env.successCalls.length, 0);
  });
}

function formTelemetry(env, eventName) {
  return env.window.dataLayer
    .filter((row) => row?.[0] === 'event' && row[1] === eventName)
    .map((row) => JSON.parse(JSON.stringify(row[2])));
}

function formPostAcceptedEvents(env) {
  return formTelemetry(env, 'form_post_accepted');
}

function formErrorEvents(env) {
  return formTelemetry(env, 'form_error');
}

function assertNoLeadConversion(env) {
  const conversionEvents = ['solvex_lead_success', 'generate_lead', 'conversion', 'form_submit'];
  assert.equal(env.window.dataLayer.some((row) => conversionEvents.includes(row?.event)
    || (row?.[0] === 'event' && conversionEvents.includes(row[1]))), false);
}

test('2xx from all six forms sends bounded GA4 telemetry for HTTP acceptance only', async () => {
  for (const profile of profiles) {
    for (const ads of [false, true]) {
      const env = createRuntimeEnvironment(profile, { fetchImpl: async () => ({ ok: true, status: 204 }) });
      attachConsent50(env);
      env.window.SolveXConsent50.apply({ analytics: true, ads });
      env.bind();
      await env.form.emit('submit').promise;
      assert.deepEqual(formPostAcceptedEvents(env), [{
        send_to: 'G-VW0JHKW0ZW', form_name: profile.formName
      }]);
      assertNoLeadConversion(env);
      assert.equal(env.fetchCalls.length, 1);
      assert.equal(env.successCalls.length, 1);
      assert.equal(env.form.resetCount, 1);
      assert.equal(env.form.dataset.deliveryState, 'SUCCEEDED');
    }
  }
});

test('HTTP acceptance requires Statistics at submit and response, without later replay', async () => {
  for (const [atSubmit, atResponse] of [[false, true], [true, false], [false, false], [true, true]]) {
    const response = deferred();
    const env = createRuntimeEnvironment(profiles[0], { fetchImpl: () => response.promise });
    attachConsent50(env);
    env.window.SolveXConsent50.apply({ analytics: atSubmit, ads: true });
    env.bind();
    const pending = env.form.emit('submit');
    env.window.SolveXConsent50.apply({ analytics: atResponse, ads: true });
    response.resolve({ ok: true, status: 200 });
    await pending.promise;
    assert.equal(formPostAcceptedEvents(env).length, Number(atSubmit && atResponse));
    env.window.SolveXConsent50.apply({ analytics: true, ads: true });
    assert.equal(formPostAcceptedEvents(env).length, Number(atSubmit && atResponse));
    assert.equal(env.successCalls.length, 1);
    assertNoLeadConversion(env);
  }
});

test('duplicate local IDs preserve delivery but emit HTTP acceptance telemetry only once per session', async () => {
  const env = createRuntimeEnvironment(profiles[0]);
  attachConsent50(env);
  env.window.SolveXConsent50.apply({ analytics: true, ads: false });
  env.bind();
  const firstLeadId = env.leadId.value;
  await env.form.emit('submit').promise;
  env.leadId.value = firstLeadId;
  await env.form.emit('submit').promise;
  assert.equal(formPostAcceptedEvents(env).length, 1);
  assert.equal(env.successCalls.length, 2);

  const reloaded = createRuntimeEnvironment(profiles[0], { sessionStorage: env.sessionStorage });
  attachConsent50(reloaded);
  reloaded.window.SolveXConsent50.apply({ analytics: true, ads: false });
  reloaded.bind();
  reloaded.leadId.value = firstLeadId;
  await reloaded.form.emit('submit').promise;
  assert.equal(reloaded.successCalls.length, 1);
  assert.equal(formPostAcceptedEvents(reloaded).length, 0);
  assertNoLeadConversion(env);
  assertNoLeadConversion(reloaded);
});

test('commercial form errors send one bounded GA4-only event per failed attempt across the six forms', async () => {
  for (const profile of profiles) {
    const cases = [
      ['OFFLINE', { onLine: false }],
      ['DELIVERY_UNKNOWN', { fetchImpl: async () => { throw Error('SYNTHETIC_PRIVATE_ERROR'); } }],
      ['HTTP_ERROR', { fetchImpl: async () => ({ ok: false, status: 500 }) }]
    ];
    for (const [errorKind, options] of cases) {
      const env = createRuntimeEnvironment(profile, options);
      attachConsent50(env);
      env.window.SolveXConsent50.apply({ analytics: true, ads: true });
      env.bind();
      await env.form.emit('submit').promise;
      assert.deepEqual(formErrorEvents(env), [{
        send_to: 'G-VW0JHKW0ZW', form_name: profile.formName, error_kind: errorKind
      }]);
      assert.equal(env.form.dataset.deliveryState, errorKind);
      assert.equal(env.fetchCalls.length, errorKind === 'OFFLINE' ? 0 : 1);
      assert.equal(env.successCalls.length, 0);
      assert.equal(env.form.resetCount, 0);
    }
  }
});

test('commercial form errors require Statistics both at submit and when emitting', async () => {
  for (const [consentAtSubmit, consentAtResponse] of [[false, true], [true, false], [false, false], [true, true]]) {
    const response = deferred();
    const env = createRuntimeEnvironment(profiles[0], { fetchImpl: () => response.promise });
    attachConsent50(env);
    env.window.SolveXConsent50.apply({ analytics: consentAtSubmit, ads: true });
    env.bind();
    const pending = env.form.emit('submit');
    await env.form.emit('submit').promise;
    assert.equal(env.fetchCalls.length, 1);
    env.window.SolveXConsent50.apply({ analytics: consentAtResponse, ads: true });
    response.resolve({ ok: false, status: 500 });
    await pending.promise;
    assert.equal(formErrorEvents(env).length, Number(consentAtSubmit && consentAtResponse));
    env.window.SolveXConsent50.apply({ analytics: true, ads: true });
    assert.equal(formErrorEvents(env).length, Number(consentAtSubmit && consentAtResponse));
  }
});

test('unknown form names and an unavailable GA4 destination are dropped', async () => {
  for (const [profile, configure] of [
    [{ ...profiles[0], formName: 'synthetic@example.test' }, () => {}],
    [profiles[0], (env) => env.document.selectorMap.clear()],
    [profiles[0], (env) => { env.document.currentScript.dataset.ga4Id = 'AW-17512988470'; }]
  ]) {
    for (const ok of [false, true]) {
      const env = createRuntimeEnvironment(profile, { fetchImpl: async () => ({ ok, status: ok ? 200 : 500 }) });
      attachConsent50(env);
      env.window.SolveXConsent50.apply({ analytics: true, ads: true });
      configure(env);
      env.bind();
      await env.form.emit('submit').promise;
      assert.equal(formPostAcceptedEvents(env).length, 0);
      assert.equal(formErrorEvents(env).length, 0);
      assert.equal(env.errorCalls.length, Number(!ok));
      assert.equal(env.successCalls.length, Number(ok));
      assertNoLeadConversion(env);
    }
  }
});

test('invalid input, successful delivery and an unavailable collector preserve existing form behavior', async () => {
  const valid = createRuntimeEnvironment(profiles[0]);
  attachConsent50(valid);
  valid.window.SolveXConsent50.apply({ analytics: true, ads: false });
  valid.bind();
  await valid.form.emit('submit').promise;
  assert.equal(formErrorEvents(valid).length, 0);
  assert.equal(formPostAcceptedEvents(valid).length, 1);
  assertNoLeadConversion(valid);
  assert.equal(valid.successCalls.length, 1);

  const invalid = createRuntimeEnvironment(profiles[0]);
  attachConsent50(invalid);
  invalid.window.SolveXConsent50.apply({ analytics: true, ads: false });
  invalid.bind(() => false);
  await invalid.form.emit('submit').promise;
  assert.equal(formErrorEvents(invalid).length, 0);
  assert.equal(invalid.fetchCalls.length, 0);

  valid.window.gtag = () => { throw Error('Collector unavailable'); };
  await valid.form.emit('submit').promise;
  assert.equal(valid.form.dataset.deliveryState, 'SUCCEEDED');
  assert.equal(valid.successCalls.length, 2);
  assert.equal(valid.submitButton.hasAttribute('disabled'), false);

  const failed = createRuntimeEnvironment(profiles[0], { fetchImpl: async () => ({ ok: false, status: 500 }) });
  attachConsent50(failed);
  failed.window.SolveXConsent50.apply({ analytics: true, ads: false });
  failed.bind();
  failed.window.gtag = () => { throw Error('Collector unavailable'); };
  await failed.form.emit('submit').promise;
  assert.equal(failed.form.dataset.deliveryState, 'HTTP_ERROR');
  assert.equal(failed.errorCalls.length, 1);
  assert.equal(failed.submitButton.hasAttribute('disabled'), false);
});

function createServiceAdapterEnvironment(profile, options) {
  const env = createRuntimeEnvironment(profile, options);
  env.form.id = "service-demo-form";
  env.document.register(env.form);
  env.statusElement.id = "service-demo-status";
  env.document.register(env.statusElement);
  env.success = registerPageElement(env.document, "service-demo-success");
  env.success.hidden = true;
  for (const name of ["name", "email", "website", "message", "privacy"]) {
    const field = env.form.querySelector('[name="' + name + '"]');
    field.id = "sd-" + name;
    field.required = name !== "website";
    if (name === "email" || name === "website") field.type = name === "email" ? "email" : "url";
    // Only the DOM validity surface is simulated here; native constraints are
    // verified separately with real browser forms and a loopback POST sink.
    Object.defineProperty(field, "validity", { get() {
      let valid = !field.required || (field.type === "checkbox" ? field.checked : Boolean(field.value));
      if (field.type === "email" && field.value) valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(field.value);
      if (field.type === "url" && field.value) { try { new URL(field.value); } catch { valid = false; } }
      return { valid };
    } });
    if (name === "privacy") field.defaultChecked = false;
    env.document.register(field);
    registerPageElement(env.document, "sd-" + name + "-error");
  }
  env.runAdapter = () => vm.runInContext(servicePageCode, env.context, { filename: "js/service-demo-form.js" });
  return env;
}

for (const profile of serviceProfiles) {
  test(profile.formName + ": real adapter binds once, validates and delegates to the real helper", async () => {
    const env = createServiceAdapterEnvironment(profile);
    assert.equal(env.form.noValidate, false);
    env.runAdapter();
    env.runAdapter();
    assert.equal(env.form.noValidate, true);
    assert.equal(env.form.listeners.get("submit").length, 1);
    for (const [name, value] of [["name", ""], ["email", "invalid"], ["website", "invalid"], ["message", "  "], ["privacy", false]]) {
      const field = env.form.querySelector('[name="' + name + '"]');
      const previous = name === "privacy" ? field.checked : field.value;
      if (name === "privacy") field.checked = value; else field.value = value;
      await env.form.emit("submit").promise;
      assert.equal(env.fetchCalls.length, 0, name + " must block transport");
      assert.equal(field.getAttribute("aria-invalid"), "true");
      assert.equal(env.document.activeElement, field);
      if (name === "privacy") field.checked = previous; else field.value = previous;
    }
    const firstId = env.leadId.value;
    await env.form.emit("submit").promise;
    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.window.dataLayer.length, 0);
    assert.equal(env.success.hidden, false);
    assert.equal(env.document.activeElement, env.success);
    assert.notEqual(env.leadId.value, firstId);
    assert.equal(env.form.querySelector('[name="privacy"]').checked, false);
    assert.equal(env.form.querySelector('[name="services[]"]').value, profile.services[0]);
    assert.equal(env.form.querySelector('[name="project_type"]').value, profile.pii.project_type);
    env.form.querySelector('[name="privacy"]').checked = true;
    await env.form.emit("submit").promise;
    assert.equal(env.fetchCalls.length, 2);
    assert.notEqual(parseRequestBody(env.fetchCalls[1]).get("lead_id"), firstId);
  });

  test(profile.formName + ": unknown names and origins never bind", () => {
    for (const change of ["name", "source", "hidden-name"]) {
      const env = createServiceAdapterEnvironment(profile);
      if (change === "name") env.form.setAttribute("name", "unknown-demo");
      if (change === "source") env.form.querySelector('[name="lead_source"]').value = "unknown-source";
      if (change === "hidden-name") env.form.querySelector('[name="form-name"]').value = "unknown-demo";
      env.runAdapter();
      assert.equal(env.form.noValidate, false);
      assert.equal(env.form.listeners.has("submit"), false);
      assert.equal(env.fetchCalls.length, 0);
    }
    const env = createRuntimeEnvironment(profile);
    assert.throws(() => env.window.SolveXNetlifyLead.bind({
      form: env.form, formName: profile.formName, leadSource: "unknown-source", validate: () => true
    }), /Invalid/);
    assert.throws(() => env.window.SolveXNetlifyLead.bind({
      form: env.form, formName: "unknown-demo", leadSource: profile.leadSource, validate: () => true
    }), /Invalid/);
  });
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function registerPageElement(document, id, options = {}) {
  const element = makeControl(document, { ...options, id });
  document.register(element);
  return element;
}

function createPageBindingEnvironment(kind) {
  const document = new FakeDocument();
  const localStorage = new FakeStorage();
  const sessionStorage = new FakeStorage();
  const bindings = [];
  const dialogs = [];
  const form = document.register(new FakeHTMLFormElement(document));
  const submitButton = addControl(form, { tag: "button", type: "submit" });

  const leadApi = {
    createDialog(options) {
      dialogs.push(options);
      return Object.freeze({ open() {}, close() {} });
    },
    bind(options) {
      bindings.push(options);
      options.form.dataset.solvexLeadBound = "1";
      options.form.noValidate = true;
    }
  };

  if (kind === "contact") {
    form.id = "contact-form";
    form.setAttribute("name", "contact-main");
    document.register(form);
    const name = addControl(form, { id: "name", name: "name", value: "" });
    const email = addControl(form, { id: "email", name: "email", value: "" });
    const phone = addControl(form, { id: "phone", name: "phone", value: "" });
    const message = addControl(form, { tag: "textarea", id: "message", name: "message", value: "" });
    const privacy = addControl(form, { id: "privacy", name: "privacy", type: "checkbox", value: "on", checked: false });
    const serviceCheckboxes = profiles[0].services.concat([
      "Software CPQ e preventivazione",
      "Portale commerciale o area B2B",
      "Planner o configuratore per arredamento",
      "Altro software o portale B2B",
      "Da definire",
      "Configuratore e-commerce"
    ]).map((value) => addControl(form, { name: "services[]", type: "checkbox", value, checked: false }));

    const servicesCheckboxGroup = registerPageElement(document, "services-checkbox-group", { tag: "fieldset" });
    servicesCheckboxGroup.hidden = true;
    const servicesFallback = registerPageElement(document, "services-fallback");
    const servicesFallbackSelect = addControl(form, { tag: "select", id: "services-fallback-select", name: "services[]" });
    servicesFallbackSelect.required = true;
    document.register(servicesFallbackSelect);

    for (const id of ["name-error", "email-error", "phone-error", "message-error", "services-error", "privacy-error", "contact-submit-status"]) {
      registerPageElement(document, id, { tag: id.includes("status") ? "p" : "span" });
    }
    registerPageElement(document, "thank-you-modal");
    registerPageElement(document, "thank-you-title", { tag: "h2" });
    registerPageElement(document, "close-modal", { tag: "button" });

    document.selectorMap.set("header", new FakeElement("header", document));
    document.selectorMap.set(".theme-toggle", new FakeElement("button", document));

    return {
      document,
      localStorage,
      sessionStorage,
      bindings,
      dialogs,
      form,
      submitButton,
      fields: { name, email, phone, message, privacy },
      serviceCheckboxes,
      servicesCheckboxGroup,
      servicesFallback,
      servicesFallbackSelect,
      leadApi,
      code: contactPageCode,
      filename: "js/contattaci.js"
    };
  }

  form.id = "mini-form";
  form.setAttribute("name", "mini-demo-configuratori");
  document.register(form);
  const name = addControl(form, { id: "mf_name", name: "name", value: "" });
  const email = addControl(form, { id: "mf_email", name: "email", value: "" });
  const projectType = addControl(form, { tag: "select", id: "mf_project_type", name: "project_type", type: "select", value: "" });
  const message = addControl(form, { tag: "textarea", id: "mf_msg", name: "message", type: "textarea", value: "" });
  const privacy = addControl(form, { id: "mf_privacy", name: "privacy", type: "checkbox", value: "on", checked: false });
  for (const id of ["mf_name_err", "mf_email_err", "mf_project_type_err", "mf_msg_err", "mf_privacy_err", "mini-submit-status"]) {
    registerPageElement(document, id, { tag: id.includes("status") ? "p" : "span" });
  }
  registerPageElement(document, "thank-you-modal-mini");
  registerPageElement(document, "thank-you-title-mini", { tag: "h2" });
  registerPageElement(document, "close-mini-modal", { tag: "button" });
  document.selectorMap.set("header", new FakeElement("header", document));
  document.selectorMap.set(".theme-toggle", new FakeElement("button", document));

  return {
    document,
    localStorage,
    sessionStorage,
    bindings,
    dialogs,
    form,
    submitButton,
    fields: { name, email, projectType, message, privacy },
    leadApi,
    code: configuratorPageCode,
    filename: "js/configuratori-3d-2d.js"
  };
}

function evaluatePageBinding(kind) {
  const page = createPageBindingEnvironment(kind);
  const media = { matches: false, addEventListener() {} };
  const location = { pathname: kind === "contact" ? "/contattaci" : "/configuratori-3d-2d", search: "", href: "https://local.invalid/" };
  const navigator = { userAgent: "node-runtime-test", onLine: true };
  const window = {
    document: page.document,
    localStorage: page.localStorage,
    sessionStorage: page.sessionStorage,
    location,
    navigator,
    SolveXNetlifyLead: page.leadApi,
    matchMedia: () => media,
    addEventListener() {},
    scrollY: 0,
    innerHeight: 900,
    scrollCalls: [],
    scrollTo(options) { this.scrollCalls.push(options); },
    innerWidth: 1440
  };
  window.window = window;
  const context = vm.createContext({
    window,
    document: page.document,
    localStorage: page.localStorage,
    sessionStorage: page.sessionStorage,
    location,
    navigator,
    URL,
    URLSearchParams,
    console,
    alert() {},
    setTimeout,
    clearTimeout,
    requestAnimationFrame: (callback) => setTimeout(callback, 0),
    cancelAnimationFrame: clearTimeout
  });
  vm.runInContext(page.code, context, { filename: page.filename });
  page.document.fire("DOMContentLoaded");
  return { ...page, window, context };
}

function setValidContactFields(page) {
  page.fields.name.value = "Ada Lovelace";
  page.fields.email.value = "ada@example.test";
  page.fields.phone.value = "";
  page.fields.message.value = "Un progetto B2B da valutare";
  page.fields.privacy.checked = true;
  page.serviceCheckboxes.forEach((field, index) => { field.checked = index === 0; });
}

function setValidConfiguratorFields(page) {
  page.fields.name.value = "Ada Lovelace";
  page.fields.email.value = "ada@example.test";
  page.fields.projectType.value = "Configuratore CPQ";
  page.fields.message.value = "Configuratore con regole prodotto";
  page.fields.privacy.checked = true;
}

for (const profile of profiles) {
  test(`${profile.formName}: legacy success query never submits or creates a lead event`, () => {
    const env = createRuntimeEnvironment(profile, { search: '?success=1&demo=1&email=QUERY_PII_SENTINEL' });
    env.bind();
    assert.equal(env.fetchCalls.length, 0);
    assert.equal(env.window.dataLayer.length, 0);
    assert.equal(env.successCalls.length, 0);
  });

  test(`${profile.formName}: invalid validation never starts a request`, async () => {
    const env = createRuntimeEnvironment(profile);
    env.bind(() => false);

    const submission = env.form.emit("submit");
    await submission.promise;

    assert.equal(submission.event.defaultPrevented, true);
    assert.equal(env.fetchCalls.length, 0);
    assert.equal(env.window.dataLayer.length, 0);
    assert.equal(env.form.dataset.deliveryState, "IDLE");
    assert.equal(env.form.resetCount, 0);
  });

  test(`${profile.formName}: offline state never starts a request`, async () => {
    const env = createRuntimeEnvironment(profile, { onLine: false });
    env.bind();

    const submission = env.form.emit("submit");
    await submission.promise;

    assert.equal(env.fetchCalls.length, 0);
    assert.equal(env.window.dataLayer.length, 0);
    assert.equal(env.form.dataset.deliveryState, "OFFLINE");
    assert.equal(env.form.resetCount, 0);
    assert.match(env.statusElement.textContent, /offline/i);
  });

  test(`${profile.formName}: denied Statistics and Marketing still allow one mocked 200`, async () => {
    const env = createRuntimeEnvironment(profile);
    assert.equal(env.window.__analyticsConsentGranted, false);
    assert.equal(env.window.__adsConsentGranted, false);
    env.bind();
    const submittedLeadId = env.leadId.value;

    const submission = env.form.emit("submit");
    await submission.promise;

    assert.equal(env.fetchCalls.length, 1);
    const call = env.fetchCalls[0];
    assert.deepEqual({
      url: call.url,
      method: call.options.method,
      contentType: call.options.headers["Content-Type"],
      credentials: call.options.credentials,
      redirect: call.options.redirect
    }, {
      url: "/",
      method: "POST",
      contentType: "application/x-www-form-urlencoded",
      credentials: "same-origin",
      redirect: "error"
    });

    const body = parseRequestBody(call);
    assertNoOfflineAdsFields(body);
    assert.deepEqual(body.getAll("form-name"), [profile.formName]);
    assert.deepEqual(body.getAll("lead_source"), [profile.leadSource]);
    assert.deepEqual(body.getAll("lead_id"), [submittedLeadId]);
    assert.deepEqual(body.getAll("services[]"), profile.services);
    for (const [name, value] of Object.entries(profile.pii)) assert.equal(body.get(name), value);

    assert.equal(env.window.dataLayer.length, 0);

    assert.equal(env.form.dataset.deliveryState, "SUCCEEDED");
    assert.equal(env.form.resetCount, 1);
    assert.equal(env.successCalls.length, 1);
    assert.equal(env.form.querySelector('[name="privacy"]').checked, false, 'reset must not restore consent');
    assert.equal(env.errorCalls.length, 0);
    assert.notEqual(env.leadId.value, submittedLeadId);
    assert.equal(env.hookCalls.clear, 1);
    assert.equal(env.submitButton.disabled, false);
    assert.equal(env.form.hasAttribute("aria-busy"), false);
    if (profile.serviceDemo) {
      assert.equal(env.form.querySelector('[name="services[]"]').value, profile.services[0]);
      assert.equal(env.form.querySelector('[name="project_type"]').value, profile.pii.project_type);
    }
  });

  test(`${profile.formName}: HTTP 500 emits no event and preserves the lead id`, async () => {
    const env = createRuntimeEnvironment(profile, { fetchImpl: async () => ({ ok: false, status: 500 }) });
    env.bind();
    const submittedLeadId = env.leadId.value;

    const submission = env.form.emit("submit");
    await submission.promise;

    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.window.dataLayer.length, 0);
    assert.equal(env.form.dataset.deliveryState, "HTTP_ERROR");
    assert.equal(env.leadId.value, submittedLeadId);
    assert.equal(env.form.resetCount, 0);
    assert.equal(env.successCalls.length, 0);
    assert.equal(env.errorCalls.length, 1);
    assert.equal(env.errorCalls[0].state, "HTTP_ERROR");
    assert.match(env.statusElement.textContent, /non è stata accettata/i);
  });

  test(`${profile.formName}: network loss has no automatic retry; explicit retry reuses the lead id`, async () => {
    const retryResponse = deferred();
    let attempt = 0;
    const env = createRuntimeEnvironment(profile, {
      fetchImpl: () => {
        attempt += 1;
        if (attempt === 1) return Promise.reject(new TypeError("synthetic response loss"));
        return retryResponse.promise;
      }
    });
    env.bind();
    const submittedLeadId = env.leadId.value;

    const firstSubmission = env.form.emit("submit");
    await firstSubmission.promise;
    assert.equal(env.fetchCalls.length, 1, "response loss must not auto-retry");
    assert.equal(env.form.dataset.deliveryState, "DELIVERY_UNKNOWN");
    assert.equal(env.window.dataLayer.length, 0);
    assert.equal(env.leadId.value, submittedLeadId);
    assert.equal(env.errorCalls[0].state, "DELIVERY_UNKNOWN");
    assert.match(env.statusElement.textContent, /potrebbe essere stata ricevuta/i);

    const retrySubmission = env.form.emit("submit");
    assert.equal(env.fetchCalls.length, 2);
    assert.equal(env.form.dataset.deliveryState, "MANUAL_RETRY");
    assert.equal(parseRequestBody(env.fetchCalls[1]).get("lead_id"), submittedLeadId);
    retryResponse.resolve({ ok: true, status: 200 });
    await retrySubmission.promise;

    assert.equal(env.form.dataset.deliveryState, "SUCCEEDED");
    assert.equal(env.window.dataLayer.length, 0);
    assert.equal(env.form.resetCount, 1);
  });

  test(`${profile.formName}: double submit while pending produces one request`, async () => {
    const response = deferred();
    const env = createRuntimeEnvironment(profile, { fetchImpl: () => response.promise });
    env.bind();

    const firstSubmission = env.form.emit("submit");
    const secondSubmission = env.form.emit("submit");
    await secondSubmission.promise;
    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.submitButton.disabled, true);
    assert.equal(env.form.getAttribute("aria-busy"), "true");

    response.resolve({ ok: true, status: 200 });
    await firstSubmission.promise;
    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.form.resetCount, 1);
    assert.equal(env.window.dataLayer.length, 0);
  });
}

const offlineAdsFields = ["gclid", "gbraid", "wbraid", "ads_offline_consent"];

function assertNoOfflineAdsFields(body) {
  for (const name of offlineAdsFields) assert.equal(body.has(name), false, name);
}

function setMarketingPreference(env, ads, analytics = false) {
  env.localStorage.setItem("cookieconsent_prefs", JSON.stringify({ analytics, ads, version: "basic50-v1" }));
  env.window.SolveXConsent50.apply({ analytics, ads });
  if (ads) env.window.__persistAdParams();
  else env.window.__clearAdParams();
}

function chooseOfflineMeasurement(env, checked = true) {
  env.offlineChoice.checked = checked;
  env.offlineChoice.emit("change", { isTrusted: true });
}

function makeOfflineAdsEnv(profile, search = "?gclid=G-MiXeD_1&gbraid=B-CLICK&wbraid=W-CLICK") {
  const env = createRuntimeEnvironment(profile, { search });
  attachConsent50(env);
  env.evaluateAttribution();
  setMarketingPreference(env, true);
  return env;
}

for (const profile of profiles) {
  test(`${profile.formName}: explicit offline choice sends one case-preserved GCLID and one marker`, async () => {
    const env = makeOfflineAdsEnv(profile);
    assert.equal(env.offlineDisclosure.hidden, true, "attribution script alone cannot reveal offline consent");
    const nativeData = new FakeFormData(env.form);
    assertNoOfflineAdsFields(new URLSearchParams(nativeData.entries));

    env.bind();
    assert.equal(env.offlineDisclosure.hidden, false);
    assert.equal(env.offlineChoice.checked, false);
    chooseOfflineMeasurement(env);
    for (const name of offlineAdsFields) {
      env.clickFields[name].disabled = false;
      env.clickFields[name].value = "UNTRUSTED-DOM-VALUE";
    }

    await env.form.emit("submit").promise;
    const body = parseRequestBody(env.fetchCalls[0]);
    assert.deepEqual(body.getAll("gclid"), ["G-MiXeD_1"]);
    assert.deepEqual(body.getAll("ads_offline_consent"), ["google_ads_offline_gclid_v1"]);
    for (const name of ["gbraid", "wbraid"]) assert.equal(body.has(name), false);
    for (const [name, expected] of [["gclid", "G-MiXeD_1"], ["gbraid", "B-CLICK"], ["wbraid", "W-CLICK"]]) {
      assert.equal(env.sessionStorage.getItem(name), expected);
      assert.equal(env.clickFields[name].value, "");
    }
    assert.equal(env.offlineChoice.checked, false);
    assert.equal(env.successCalls.length, 1);
    assertNoLeadConversion(env);
    assert.doesNotMatch(JSON.stringify(env.window.dataLayer), /G-MiXeD_1|google_ads_offline_gclid_v1/);

    await env.form.emit("submit").promise;
    assertNoOfflineAdsFields(parseRequestBody(env.fetchCalls[1]));
  });

  test(`${profile.formName}: Marketing withdrawal clears browser click IDs and the offline selection`, async () => {
    const env = makeOfflineAdsEnv(profile);
    env.bind();
    chooseOfflineMeasurement(env);
    for (const name of ["gclid", "gbraid", "wbraid"]) env.localStorage.setItem(name, "STALE-LEGACY-VALUE");
    setMarketingPreference(env, false);
    assert.equal(env.offlineDisclosure.hidden, true);
    assert.equal(env.offlineChoice.checked, false);
    assert.equal(env.offlineChoice.disabled, true);

    await env.form.emit("submit").promise;
    assertNoOfflineAdsFields(parseRequestBody(env.fetchCalls[0]));
    for (const name of ["gclid", "gbraid", "wbraid"]) {
      assert.equal(env.sessionStorage.getItem(name), null);
      assert.equal(env.localStorage.getItem(name), null);
    }
    assert.equal(env.successCalls.length, 1);
  });
}

test("offline proof requires explicit selection and a readable current Marketing choice", async () => {
  const scenarios = [
    { change() {} },
    { change(env) { env.offlineChoice.checked = true; env.offlineChoice.emit("change"); } },
    { change(env) { chooseOfflineMeasurement(env); chooseOfflineMeasurement(env, false); } },
    { change(env) { chooseOfflineMeasurement(env); env.localStorage.removeItem("cookieconsent_prefs"); } },
    { change(env) { chooseOfflineMeasurement(env); env.localStorage.getItem = () => { throw Error("Storage blocked"); }; } },
    { change(env) { chooseOfflineMeasurement(env); env.sessionStorage.setItem("gclid", "NEW-DIFFERENT-CLICK"); } },
    { search: "?gclid=bad%20value", change(env) { chooseOfflineMeasurement(env); } },
    { search: "?gbraid=B-CLICK&wbraid=W-CLICK", change(env) { chooseOfflineMeasurement(env); } }
  ];
  for (const { search, change } of scenarios) {
    const env = makeOfflineAdsEnv(profiles[0], search);
    env.bind();
    change(env);
    await env.form.emit("submit").promise;
    assertNoOfflineAdsFields(parseRequestBody(env.fetchCalls[0]));
    assert.equal(env.successCalls.length, 1);
  }
});

test("Marketing regrant and cross-tab preference updates require a new explicit per-form choice", async () => {
  for (const update of [
    (env) => { setMarketingPreference(env, false); setMarketingPreference(env, true); },
    (env) => env.window.dispatchEvent(Object.assign(new Event("storage"), { key: "cookieconsent_prefs" }))
  ]) {
    const env = makeOfflineAdsEnv(profiles[0]);
    env.bind();
    chooseOfflineMeasurement(env);
    update(env);
    assert.equal(env.offlineChoice.checked, false);
    await env.form.emit("submit").promise;
    assertNoOfflineAdsFields(parseRequestBody(env.fetchCalls[0]));
    assert.equal(env.successCalls.length, 1);
  }
});

test("withdrawal after dispatch prevents offline evidence on a deliberate retry", async () => {
  const firstResponse = deferred();
  let attempt = 0;
  const env = createRuntimeEnvironment(profiles[0], {
    search: "?gclid=G-CLICK",
    fetchImpl: () => (++attempt === 1 ? firstResponse.promise : Promise.resolve({ ok: true, status: 200 }))
  });
  attachConsent50(env);
  env.evaluateAttribution();
  setMarketingPreference(env, true);
  env.bind();
  chooseOfflineMeasurement(env);

  const pending = env.form.emit("submit");
  const firstBody = parseRequestBody(env.fetchCalls[0]);
  assert.equal(firstBody.get("ads_offline_consent"), "google_ads_offline_gclid_v1");
  setMarketingPreference(env, false);
  firstResponse.reject(Error("Synthetic transport loss"));
  await pending.promise;
  assert.equal(env.fetchCalls.length, 1);
  assert.equal(env.form.dataset.deliveryState, "DELIVERY_UNKNOWN");

  await env.form.emit("submit").promise;
  const retryBody = parseRequestBody(env.fetchCalls[1]);
  assertNoOfflineAdsFields(retryBody);
  assert.equal(retryBody.get("lead_id"), firstBody.get("lead_id"));
  assert.equal(env.successCalls.length, 1);
});

test("contattaci.js binds the exact contract and validates the enhanced multi-select", () => {
  const page = evaluatePageBinding("contact");
  assert.equal(page.bindings.length, 1);
  assert.equal(page.dialogs.length, 1);
  const binding = page.bindings[0];
  assert.equal(binding.form, page.form);
  assert.equal(binding.formName, "contact-main");
  assert.equal(binding.leadSource, "contattaci_page");
  assert.equal(typeof binding.validate, "function");
  assert.equal(page.servicesCheckboxGroup.hidden, false);
  assert.equal(page.servicesFallback.hidden, true);
  assert.equal(page.servicesFallbackSelect.disabled, true);
  assert.equal(page.servicesFallbackSelect.required, false);

  assert.equal(binding.validate(), false, "empty form must be invalid");
  setValidContactFields(page);
  assert.equal(binding.validate(), true);

  page.serviceCheckboxes.forEach((field) => { field.checked = false; });
  assert.equal(binding.validate(), false, "zero services must be invalid");
  page.serviceCheckboxes[0].checked = true;
  page.serviceCheckboxes[1].checked = true;
  assert.equal(binding.validate(), true, "multiple services must remain valid");

  page.fields.email.value = "not-an-email";
  assert.equal(binding.validate(), false);
  setValidContactFields(page);
  page.fields.phone.value = "12";
  assert.equal(binding.validate(), false);
  setValidContactFields(page);
  page.fields.privacy.checked = false;
  assert.equal(binding.validate(), false);
});
test("configuratori-3d-2d.js binds the exact mini-form contract and validates required fields", () => {
  const page = evaluatePageBinding("configurator");
  assert.equal(page.bindings.length, 1);
  assert.equal(page.dialogs.length, 1);
  const binding = page.bindings[0];
  assert.equal(binding.form, page.form);
  assert.equal(binding.formName, "mini-demo-configuratori");
  assert.equal(binding.leadSource, "configuratori_3d");
  assert.equal(typeof binding.validate, "function");
  assert.equal(binding.validate(), false, "empty mini-form must be invalid");

  setValidConfiguratorFields(page);
  assert.equal(binding.validate(), true);
  for (const [key, invalid] of [["name", ""], ["email", "invalid"], ["projectType", ""], ["message", ""]]) {
    setValidConfiguratorFields(page);
    page.fields[key].value = invalid;
    assert.equal(binding.validate(), false, `${key} must remain required/valid`);
  }
  setValidConfiguratorFields(page);
  page.fields.privacy.checked = false;
  assert.equal(binding.validate(), false, "privacy consent must remain required");
});

test("contact template keeps the deterministic no-JS fallback and one eight-option source", () => {
  const template = fs.readFileSync(path.join(root, "src", "contattaci.njk"), "utf8");
  const optionsBlock = template.match(/{% set serviceOptions = \[([\s\S]*?)\] %}/);
  assert.ok(optionsBlock, "serviceOptions must remain explicit in the contact template");
  const actualOptions = [...optionsBlock[1].matchAll(/"([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(actualOptions, [
    "Configuratore 2D/3D",
    "Configuratore e-commerce",
    "Software CPQ e preventivazione",
    "Portale commerciale o area B2B",
    "Planner o configuratore per arredamento",
    "Automazioni AI",
    "Altro software o portale B2B",
    "Da definire"
  ]);
  assert.equal((template.match(/{% for option in serviceOptions %}/g) || []).length, 2, "JS and no-JS controls must share one option source");
  assert.match(template, /<fieldset id="services-checkbox-group"[^>]*\shidden(?:\s|>)/);
  const fallbackOpenTag = template.match(/<select id="services-fallback-select"[^>]*>/)?.[0] || "";
  assert.match(fallbackOpenTag, /\brequired\b/);
  assert.doesNotMatch(fallbackOpenTag, /\bdisabled\b/);
  assert.match(template, /<form id="contact-form"[\s\S]*?name="contact-main"[\s\S]*?method="POST"[\s\S]*?data-netlify="true"/);
});

// Task41: actual page validators coupled to the unchanged lead helper. The
// transport is an in-memory mock that rejects any non-loopback-relative URL.
function bindPageToRealHelper41(page, fetchImpl) {
  const profile = profiles.find(p => p.key === (page.form.id === 'contact-form' ? 'contact' : 'configurator'));
  addControl(page.form, {name:'form-name',type:'hidden',value:profile.formName});
  addControl(page.form, {name:'lead_source',type:'hidden',value:profile.leadSource});
  addControl(page.form, {name:'lead_id',type:'hidden',value:''});
  page.fetchCalls = [];
  page.window.crypto = {randomUUID:nextUuidFactory()};
  page.window.dataLayer = [];
  page.window.__analyticsConsentGranted = false;
  page.window.__adsConsentGranted = false;
  page.window.fetch = (url,options) => {
    assert.equal(url,'/','Only mock receiver permitted');
    page.fetchCalls.push({url,options});
    return (fetchImpl || (async()=>({ok:true,status:200})))(url,options);
  };
  page.context.HTMLFormElement = FakeHTMLFormElement;
  page.context.FormData = FakeFormData;
  page.context.Uint8Array = Uint8Array;
  // The initial binding above is only a capture stub, not a submit listener.
  delete page.form.dataset.solvexLeadBound;
  vm.runInContext(leadHelperCode,page.context,{filename:'js/netlify-lead-form.js'});
  page.window.SolveXNetlifyLead.bind(page.bindings[0]);
  page.window.SolveXNetlifyLead.bind(page.bindings[0]);
  return page;
}

for (const kind of ['contact','configurator']) {
  const valid = kind === 'contact' ? setValidContactFields : setValidConfiguratorFields;
  const invalidFields = kind === 'contact' ? ['name','email','phone','services','message','privacy'] : ['name','email','projectType','message','privacy'];
  for (const key of invalidFields) {
    test(`41 ${kind}: first error ${key}, one focus, values retained, zero mock POST`,async()=>{
      const page=bindPageToRealHelper41(evaluatePageBinding(kind));
      valid(page);
      let target;
      if(key==='services') {
        page.serviceCheckboxes.forEach(f=>{f.checked=false;});
        page.serviceCheckboxes[0].disabled=true;
        target=page.serviceCheckboxes[1];
        page.fields.message.value=''; // Services precedes message in the real DOM.
      } else {
        target=page.fields[key];
        if(key==='privacy')target.checked=false;
        else target.value=key==='phone'?'bad':key==='email'?'invalid':'';
      }
      const before=page.form.controls.map(f=>[f.value,f.checked]);
      await page.form.emit('submit').promise;
      assert.equal(page.document.activeElement,target);
      assert.equal(page.form.controls.reduce((n,f)=>n+(f.focusCalls?.length||0),0),1);
      assert.equal(target.focusCalls[0].preventScroll,true);
      assert.equal(page.fetchCalls.length,0);
      assert.deepEqual(page.form.controls.map(f=>[f.value,f.checked]),before);
      assert.equal(page.form.listeners.get('submit').length,1);
      if(key==='services')assert.notEqual(target,page.servicesFallbackSelect);
    });
  }
  test(`41 ${kind}: scroll avoids header, instant even with reduced motion, no extra focus`,()=>{
    const page=evaluatePageBinding(kind);
    page.window.matchMedia=()=>({matches:true,addEventListener(){}});
    page.window.scrollY=500;
    page.document.querySelector('header').rect={top:0,bottom:90};
    page.fields.name.rect={top:20,bottom:60};
    assert.equal(page.bindings[0].validate(),false);
    assert.equal(page.fields.name.focusCalls.length,1);
    assert.deepEqual(JSON.parse(JSON.stringify(page.window.scrollCalls)),[{top:414,behavior:'instant'}]);
  });
  test(`41 ${kind}: valid HTTP error preserves values, deliberate retry succeeds and resets`,async()=>{
    let calls=0;
    const page=bindPageToRealHelper41(evaluatePageBinding(kind),async()=>({ok:++calls>1,status:calls===1?503:200}));
    valid(page);
    const before=page.form.controls.map(f=>[f.value,f.checked]);
    await page.form.emit('submit').promise;
    assert.equal(page.fetchCalls.length,1);
    assert.equal(page.window.dataLayer.length,0);
    assert.deepEqual(page.form.controls.map(f=>[f.value,f.checked]),before);
    assert.equal(page.form.controls.reduce((n,f)=>n+(f.focusCalls?.length||0),0),0);
    await page.form.emit('submit').promise;
    assert.equal(page.fetchCalls.length,2,'One additional POST only after explicit second submit');
    assert.equal(page.window.dataLayer.length,0);
    assert.equal(page.fields.privacy.checked,false);
    assert.equal(page.form.listeners.get('submit').length,1);
    assert.equal(page.window.scrollCalls.length,0);
  });
}
