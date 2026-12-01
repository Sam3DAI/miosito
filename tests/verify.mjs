import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  BASE_COMMIT,
  FROZEN_PASSTHROUGH_FILES,
  GENERATED_ROUTES,
  OWNED_STATIC_FILES,
  TASK_BASE_COMMIT,
  assertMeasurementMode,
  assertUniqueDestinations
} from "../eleventy.config.js";
import {
  canonicalPathSort,
  compareInventories
} from "./inventory-comparator.mjs";
import {
  compareRawBuffers,
  hashFileWithGitFilters,
  readGitBlobBuffer,
  resolveGitBlobObjectId
} from "./git-binary-reader.mjs";
import {
  canonicalizeHtmlContractMarkup,
  canonicalizeRenderedText
} from "./html-contract.mjs";
import { verifyRealBinaryOutputs } from "./binary-post-build.mjs";
import { assertVisual32Html, assertVisual32Sources, assertDisplayOnly32, assertVisualEvidence32 } from "./visual-consistency-32.mjs";
import { assertPolish33Html, assertPolish33Sources } from "./site-final-polish-33.mjs";
import { assertLaunch36Sources, assertLaunch36Html, beforeLegacyHostGuard36 } from "./launch-readiness-36.mjs";
import { assertQuote38Sources, assertQuote38Html } from "./quote-cta-38.mjs";
import { assertNonvisual40Sources, assertNonvisual40Html, beforeNonvisual40, beforePrivacy40Html } from "./nonvisual-readiness-40.mjs";
import { assertNonvisual41Sources } from "./nonvisual-closure-41.mjs";
import { assertRetirement42Sources, assertRetirement42Output } from "./legacy-retirement-42r1.mjs";
import { assertOriginalSources, assertOriginalHtml, isDeferredOriginalImage } from "./original-images-31.mjs";
import { publishedImageFiles43, assertCleanSources43, assertCleanOutput43 } from "./clean-images-43.mjs";
import { assertProof44Sources } from "./project-proof-ui-44.mjs";
import { galleryStatic44r2, galleryStatic46, assertGallerySources44r2, assertGalleryHtml44r2, isDeferredGallery44r2 } from "./project-galleries-44r2.mjs";
import { wdStaticFiles46, assertWd46Sources, assertWd46Output } from "./wd-static-46.mjs";
import { orderWdOwnedStaticFiles47 } from "./wd-owned-registry47.mjs";
import { assertDetailInventory46, assertUi46Html } from "./site-ui-46.mjs";
import { beforeWd46 } from "./site-wd-delta-46.mjs";
import { siteFooter46 } from "./site-footer-46.mjs";
import { UTILITY_CTA47_FROZEN_FILES, assertUtilityCta47Sources, assertUtilityCta47Output, beforeUtilityCta47 } from "./utility-cta47.mjs";
import { assertMobileHoverOutput47R1 } from "./mobile-hover-47r1.mjs";
import { assertInputOutput47R2 } from "./input-modality-47r2.mjs";
import { assertEditorialMotionOutput47R3 } from "./editorial-motion-47r3.mjs";
import { assert48Current } from "./prelaunch-48-literals.mjs";
import { assertConsent50Sources, beforeConsent50LegalHtml } from "./consent-50-literals.mjs";
import { beforeDocs50, assertPublicLinkExtensions50 } from "./docs-50-literals.mjs";
import { media50r1, mediaFiles50r1, assertMediaSources50R1, assertMediaOutput50R1 } from "./local-media50r1.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outputRoot = path.join(root, "_site");
assertMediaSources50R1(root);
assertConsent50Sources(root);
assert48Current(root);
assertProof44Sources(root);
assertGallerySources44r2(root);
const eleventyCli = path.join(root, "node_modules", "@11ty", "eleventy", "cmd.cjs");
const maxBuffer = 64 * 1024 * 1024;
const htmlBudget = 65 * 1024;
// Exact routes enlarged by the approved, readable no-JS details and 20-view gallery.
// Other routes retain 65 KiB; gzip and initial-transfer gates remain independent.
const htmlBudgets46 = Object.freeze({ "/": 100 * 1024, "/software-cpq-portali-commerciali": 72 * 1024, "/automazioni-ai-business": 76 * 1024 });
const htmlGzipBudget46 = 22 * 1024;
const sharedCssGzipBudget = 14 * 1024;
const shellJsGzipBudget = 5 * 1024;
const initialTransferBudget = 700 * 1024;

// Independent, reviewable oracle. These values intentionally do not come from
// eleventy.config.js: the verifier must fail if implementation and config drift
// together.
const EXPECTED_FROZEN_PASSTHROUGH_FILES = Object.freeze([
  "_redirects",
  "assets/iphone_16_pro_configuratore_3d.glb",
  "css/404.css",
  "css/automazioni-ai-business.css",
  "css/index.css",
  "css/privacy-policy.css",
  "css/termini-condizioni.css",
  "favicon-32.png",
  "favicon.ico",
  "js/404.js",
  "js/ad-attribution-consent.js",
  "js/automazioni-ai-business.js",
  "js/ga-autotrack.js",
  "js/index.js",
  "js/privacy-policy.js",
  "js/termini-condizioni.js",
  "logo-112.png",
  "richiesta-ricevuta.html",
  "robots.txt"
]);

const EXPECTED_OWNED_STATIC_FILES = Object.freeze([
  ...mediaFiles50r1,
  ...galleryStatic46,
  "css/wd-ecommerce-embed.css",
  "js/wd-ecommerce-embed.js",
  "js/wd-availability.js",
  "demo/ecommerce/launch.js",
  ...orderWdOwnedStaticFiles47(wdStaticFiles46(root)),
  ...galleryStatic44r2,
  "404.html",
  "js/configuratori-3d-2d.js",
  "css/cookie-banner.css",
  "js/cookie-banner.js",
  "js/consent-basic50.js",
  "js/contattaci.js",
  "css/foundation.css",
  "css/site-shell.css",
  "css/marketing-pages.css",
  "css/configuratori-3d-2d.css",
  "css/contattaci.css",
  "js/site-shell.js",
  "css/service-demo-form.css",
  "js/service-demo-form.js",
  "js/netlify-lead-form.js",
  "sitemap.xml",
  ...publishedImageFiles43
]);

const EXPECTED_GENERATED_ROUTES = Object.freeze([
  Object.freeze({
    source: "src/index.njk",
    destination: "index.html",
    publicUrl: "/",
    canonical: "https://solvex-ai3d.com",
    title: "Configuratori, CPQ e Portali Commerciali su Misura | SolveX AI3D",
    h1: "Configuratori e software commerciali. Su misura.",
    schemaTypes: Object.freeze(["Organization", "WebSite"]),
    hasFaq: true
  }),
  Object.freeze({
    source: "src/chi-siamo.njk",
    destination: "chi-siamo.html",
    publicUrl: "/chi-siamo",
    canonical: "https://solvex-ai3d.com/chi-siamo",
    title: "Chi siamo | SolveX AI3D",
    h1: "Un partner tecnico per configuratori e software commerciali.",
    schemaTypes: Object.freeze(["AboutPage", "Organization", "BreadcrumbList"]),
    hasFaq: false
  }),
  Object.freeze({
    source: "src/configuratori-3d-2d.njk",
    destination: "configuratori-3d-2d.html",
    publicUrl: "/configuratori-3d-2d",
    canonical: "https://solvex-ai3d.com/configuratori-3d-2d",
    title: "Configuratori Web 2D/3D su Misura per Aziende | SolveX AI3D",
    h1: "Configuratori su misura. Scegli quale.",
    schemaTypes: Object.freeze(["Service", "BreadcrumbList", "FAQPage"]),
    hasFaq: true,
    measurementMode: "gtm-verified",
    profile: "configurator"
  }),
  Object.freeze({
    source: "src/configuratori-ecommerce.njk",
    destination: "configuratori-ecommerce.html",
    publicUrl: "/configuratori-ecommerce",
    canonical: "https://solvex-ai3d.com/configuratori-ecommerce",
    title: "Configuratori E-commerce su Misura | SolveX AI3D",
    h1: "Configuratori e-commerce su misura. Per prodotti personalizzabili.",
    schemaTypes: Object.freeze(["Service", "BreadcrumbList", "FAQPage"]),
    hasFaq: true,
    measurementMode: "gtm-verified",
    formProfile: "service-demo"
  }),
  Object.freeze({
    source: "src/software-cpq-portali-commerciali.njk",
    destination: "software-cpq-portali-commerciali.html",
    publicUrl: "/software-cpq-portali-commerciali",
    canonical: "https://solvex-ai3d.com/software-cpq-portali-commerciali",
    title: "Software CPQ e Portali Commerciali su Misura | SolveX AI3D",
    h1: "Software CPQ e portali commerciali. Su misura.",
    schemaTypes: Object.freeze(["Service", "BreadcrumbList", "FAQPage"]),
    hasFaq: true,
    measurementMode: "gtm-verified",
    formProfile: "service-demo"
  }),
  Object.freeze({
    source: "src/planner-configuratori-arredamento.njk",
    destination: "planner-configuratori-arredamento.html",
    publicUrl: "/planner-configuratori-arredamento",
    canonical: "https://solvex-ai3d.com/planner-configuratori-arredamento",
    title: "Planner e Configuratori per Arredamento B2B | SolveX AI3D",
    h1: "Planner e configuratori per arredamento. Pensati per produttori e rivenditori.",
    schemaTypes: Object.freeze(["Service", "BreadcrumbList", "FAQPage"]),
    hasFaq: true,
    measurementMode: "gtm-verified",
    formProfile: "service-demo"
  }),
  Object.freeze({
    source: "src/automazioni-ai-business.njk",
    destination: "automazioni-ai-business.html",
    publicUrl: "/automazioni-ai-business",
    canonical: "https://solvex-ai3d.com/automazioni-ai-business",
    title: "Automazioni AI per Processi Commerciali | SolveX AI3D",
    h1: "Automazioni AI. Integrate nei processi commerciali.",
    schemaTypes: Object.freeze(["Service", "BreadcrumbList", "FAQPage"]),
    hasFaq: true,
    measurementMode: "gtm-verified",
    formProfile: "service-demo"
  }),
  Object.freeze({
    source: "src/contattaci.njk",
    destination: "contattaci.html",
    publicUrl: "/contattaci",
    canonical: "https://solvex-ai3d.com/contattaci",
    title: "Contatti | Configuratori e Software Commerciali | SolveX AI3D",
    h1: "Raccontaci il prodotto. O il processo da semplificare.",
    schemaTypes: Object.freeze(["ContactPage", "Organization", "BreadcrumbList"]),
    hasFaq: true,
    measurementMode: "gtm-verified",
    profile: "lead"
  }),
  Object.freeze({
    source: "src/privacy-policy.njk",
    baseline: "privacy-policy.html",
    destination: "privacy-policy.html",
    publicUrl: "/privacy-policy",
    canonical: "https://solvex-ai3d.com/privacy-policy",
    title: "Informativa privacy e cookie | SolveX AI3D",
    h1: "Informativa sulla Privacy",
    schemaTypes: Object.freeze(["WebPage", "BreadcrumbList"]),
    hasFaq: false,
    legal: true
  }),
  Object.freeze({
    source: "src/termini-condizioni.njk",
    baseline: "termini-condizioni.html",
    destination: "termini-condizioni.html",
    publicUrl: "/termini-condizioni",
    canonical: "https://solvex-ai3d.com/termini-condizioni",
    title: "Termini e Condizioni | SolveX AI3D - Regole Uso Servizi",
    h1: "Termini e Condizioni",
    schemaTypes: Object.freeze(["WebPage", "BreadcrumbList"]),
    hasFaq: false,
    legal: true
  })
]);

const functionalProtectedFiles = Object.freeze([
  "js/contattaci.js",
  "js/ad-attribution-consent.js",
  "assets/iphone_16_pro_configuratore_3d.glb"
]);

const legacyReferenceFiles = Object.freeze([
  "chatbot-ai-intelligenti.html",
  "css/chatbot-ai-intelligenti.css",
  "js/chatbot-ai-intelligenti.js",
  "chatbot/css/main.9ba5c9e2.css",
  "chatbot/css/main.9ba5c9e2.css.map",
  "chatbot/js/main.996591d1.js",
  "chatbot/js/main.996591d1.js.LICENSE.txt",
  "chatbot/js/main.996591d1.js.map",
  "siti-web-custom-seo.html",
  "css/siti-web-custom-seo.css",
  "js/siti-web-custom-seo.js"
]);

const exactSitemapUrls = Object.freeze([
  "https://solvex-ai3d.com/",
  "https://solvex-ai3d.com/chi-siamo",
  "https://solvex-ai3d.com/configuratori-3d-2d",
  "https://solvex-ai3d.com/configuratori-ecommerce",
  "https://solvex-ai3d.com/software-cpq-portali-commerciali",
  "https://solvex-ai3d.com/planner-configuratori-arredamento",
  "https://solvex-ai3d.com/automazioni-ai-business",
  "https://solvex-ai3d.com/contattaci",
  "https://solvex-ai3d.com/privacy-policy",
  "https://solvex-ai3d.com/termini-condizioni"
]);

const expectedDescriptions = Object.freeze({
  "index.html": "Configuratori web, software CPQ, portali commerciali e planner su misura per aziende che gestiscono prodotti, listini e preventivi complessi.",
  "chi-siamo.html": "SolveX è un partner tecnico snello per configuratori, software CPQ, portali B2B e processi commerciali: responsabilità diretta e competenze specialistiche quando servono.",
  "configuratori-3d-2d.html": "Configuratori web 2D, 3D e AR su misura per guidare configurazioni, applicare regole, supportare preventivi e rendere più chiara la scelta del prodotto.",
  "configuratori-ecommerce.html": "Configuratori e-commerce su misura per guidare varianti, materiali, accessori, prezzi e ordini, con integrazioni valutate sulla piattaforma esistente.",
  "software-cpq-portali-commerciali.html": "Software CPQ e portali B2B su misura per configurazioni, listini, sconti, preventivi, ruoli e documenti nei processi commerciali complessi.",
  "planner-configuratori-arredamento.html": "Planner e configuratori B2B per produttori, rivenditori, showroom e reti vendita: composizioni, misure, finiture, prezzi e preventivi.",
  "automazioni-ai-business.html": "Automazioni AI integrate in form, email, CRM e portali per leggere documenti, classificare richieste e supportare workflow commerciali supervisionati.",
  "contattaci.html": "Condividi con SolveX obiettivi, utenti, dati e complessità di un configuratore, un software CPQ, un portale B2B o un processo commerciale da semplificare.",
  "privacy-policy.html": "Informazioni sui dati trattati tramite il sito SolveX AI3D, sui moduli di contatto e demo e sulla gestione delle preferenze statistiche e pubblicitarie.",
  "termini-condizioni.html": "Termini e Condizioni di SolveX AI3D: regole per l'uso del sito e dei servizi di configurazione di prodotto 2D/3D, configuratori e-commerce, CPQ e portali commerciali, planner per arredamento e automazioni AI."
});

const expectedFaqQuestions = Object.freeze({
  "index.html": Object.freeze([
    "Quanto costa un configuratore su misura?",
    "Si integra nel sito o e-commerce esistente?",
    "È meglio un configuratore 2D o 3D?",
    "Può gestire prezzi, regole e preventivi?",
    "È adatto anche alle PMI?"
  ]),
  "configuratori-3d-2d.html": Object.freeze([
    "Quali sono le differenze tra configuratore e-commerce, portale commerciale, configuratore CPQ e planner per arredamento?",
    "Meglio un configuratore 2D o un configuratore 3D?",
    "Un configuratore si integra nel sito o e-commerce che uso già oggi?",
    "Un configuratore può gestire anche regole prodotto, prezzi e preventivi?",
    "Si può partire da un catalogo, listino o processo già esistente?",
    "Per quali aziende ha davvero senso realizzare un configuratore su misura?"
  ]),
  "configuratori-ecommerce.html": Object.freeze([
    "Il configuratore può integrarsi nell’e-commerce esistente?",
    "Può aggiornare il prezzo mentre cambiano le opzioni?",
    "Serve sempre il 3D?",
    "La configurazione può essere salvata o condivisa?",
    "È compatibile con WooCommerce o PrestaShop?"
  ]),
  "software-cpq-portali-commerciali.html": Object.freeze([
    "Che differenza c'è tra un CPQ e un semplice configuratore?",
    "Può gestire listini e sconti diversi per agente o cliente?",
    "Il portale può generare preventivi e PDF?",
    "Si collega a ERP, CRM o altri sistemi?",
    "Si può partire da un solo flusso commerciale?"
  ]),
  "planner-configuratori-arredamento.html": Object.freeze([
    "Il planner è pensato per produttori o rivenditori?",
    "Può controllare misure e incompatibilità?",
    "La visualizzazione deve essere in 3D?",
    "Può preparare prezzi e preventivi?",
    "È pensato anche per clienti privati?"
  ]),
  "automazioni-ai-business.html": Object.freeze([
    "Quali processi commerciali si prestano all'automazione AI?",
    "L'AI può collegarsi a form, email, CRM o portali?",
    "Gli output vengono controllati da una persona?",
    "Può lavorare su PDF, listini e documenti interni?",
    "Da dove conviene iniziare?"
  ]),
  "contattaci.html": Object.freeze([
    "Serve già un capitolato?",
    "È possibile partire da cataloghi o processi esistenti?",
    "Quando arriva una stima?"
  ])
});

const expectedHeaderLinks = Object.freeze([
  ["/", "SolveX AI3D"],
  ["/configuratori-3d-2d", "Configuratori"],
  ["/configuratori-ecommerce", "Configuratori e-commerce"],
  ["/software-cpq-portali-commerciali", "CPQ e software commerciali"],
  ["/planner-configuratori-arredamento", "Planner e arredamento"],
  ["/automazioni-ai-business", "Automazioni AI"],
  ["/#progetti", "Progetti"],
  ["/chi-siamo#metodo", "Metodo"],
  ["/chi-siamo", "Chi siamo"],
  ["/contattaci", "Contatti"],
  ["/contattaci#contatti", "Richiedi un preventivo"],
  ["mailto:info@solvex-ai3d.com", "info@solvex-ai3d.com"],
  ["tel:+393474380837", "+39 3474380837"],
  ["https://www.instagram.com/solvex_ai3d/", "Instagram"],
  ["https://x.com/SolveX_AI3D", "X"],
  ["https://www.linkedin.com/company/108791484", "LinkedIn"]
]);

const allowedHeaderHrefs = Object.freeze(new Set(expectedHeaderLinks.map(([href]) => href)));

const allowedFooterHrefs = Object.freeze(new Set([
  "/", "/configuratori-3d-2d", "/configuratori-ecommerce",
  "/software-cpq-portali-commerciali", "/planner-configuratori-arredamento",
  "/automazioni-ai-business", "/#progetti", "/chi-siamo#metodo", "/chi-siamo",
  "/contattaci", "/privacy-policy", "/termini-condizioni",
  "mailto:info@solvex-ai3d.com", "tel:+393474380837",
  "https://www.instagram.com/solvex_ai3d/", "https://x.com/SolveX_AI3D",
  "https://www.linkedin.com/company/108791484"
]));

const expectedFooterLinks = Object.freeze([
  ["/", "SolveX AI3D"],
  ["/configuratori-3d-2d", "Configuratori"],
  ["/configuratori-ecommerce", "Configuratori e-commerce"],
  ["/software-cpq-portali-commerciali", "CPQ e software commerciali"],
  ["/planner-configuratori-arredamento", "Planner e arredamento"],
  ["/automazioni-ai-business", "Automazioni AI"],
  ["/#progetti", "Progetti"],
  ["/chi-siamo#metodo", "Metodo"],
  ["/chi-siamo", "Chi siamo"],
  ["/contattaci", "Contatti"],
  ["/privacy-policy", "Privacy"],
  ["/termini-condizioni", "Termini"],
  ["mailto:info@solvex-ai3d.com", "info@solvex-ai3d.com"],
  ["tel:+393474380837", "+39 3474380837"],
  ["https://www.instagram.com/solvex_ai3d/", "Instagram"],
  ["https://x.com/SolveX_AI3D", "X"],
  ["https://www.linkedin.com/company/108791484", "LinkedIn"],
  ["/contattaci", "Parliamo del tuo progetto"]
]);

const requiredContent = Object.freeze({
  "index.html": Object.freeze([
    "Trasformiamo prodotti, listini e regole di vendita in strumenti web per configurare, preventivare e vendere con meno errori.",
    "Quando il prodotto è complesso, la vendita non deve esserlo.",
    "Una soluzione. Per ogni processo di vendita.",
    "Dal catalogo al preventivo. In un unico flusso.",
    "Alcuni dei nostri progetti",
    "BiliardItaly",
    "Linea Oro",
    "Pilan",
    "Un interlocutore diretto. Un flusso snello e veloce.",
    "Hai un processo fuori standard?",
    "Raccontaci il tuo processo"
  ]),
  "chi-siamo.html": Object.freeze([
    "Struttura snella",
    "Referente chiaro",
    "Responsabilità diretta",
    "Operiamo tra il modello freelance e quello di un’agenzia",
    "Coinvolgiamo competenze verticali quando una fase richiede esperienza specifica.",
    "Prima si chiarisce il processo. Poi si costruisce."
  ]),
  "configuratori-3d-2d.html": Object.freeze([
    "Le soluzioni che proponiamo sono sempre progettate attorno al tuo processo reale.",
    "I contesti in cui fanno la differenza.",
    "Demo 3D. Anche in Realtà Aumentata.",
    "Progetti descritti per funzione.",
    "Descrivi il configuratore che vorresti."
  ]),
  "configuratori-ecommerce.html": Object.freeze([
    "Esperienza guidata",
    "Compatibilità e vincoli",
    "Prezzo dinamico",
    "2D, 3D e AR quando utili",
    "Salvataggio e condivisione",
    "Carrello e ordine",
    "Shopify, WooCommerce, PrestaShop, ecc. Integrazioni su misura."
  ]),
  "software-cpq-portali-commerciali.html": Object.freeze([
    "Listini, sconti e prezzi",
    "Preventivi e PDF",
    "Account, ruoli e autorizzazioni",
    "Salvataggi e duplicazioni",
    "Agenti, dealer e clienti B2B",
    "Importazioni",
    "Dashboard",
    "Non sai se rientri correttamente nella scelta di un CPQ?"
  ]),
  "planner-configuratori-arredamento.html": Object.freeze([
    "Produttori",
    "Rivenditori",
    "Showroom",
    "Reti vendita",
    "Composizioni modulari",
    "Misure e vincoli",
    "Finiture e varianti",
    "Vista 2D o 3D",
    "Prezzi e preventivi"
  ]),
  "automazioni-ai-business.html": Object.freeze([
    "L’AI serve quando migliora un’attività.",
    "Estrazione da PDF e listini",
    "Classificazione",
    "Documenti e bozze di offerta",
    "Assistenza contestuale",
    "Form, email, CRM e portali",
    "Controlli sui workflow",
    "Ricerca documentale",
    "Assistenti interni contestuali",
    "Automazione supervisionata"
  ]),
  "contattaci.html": Object.freeze([
    "Serve già un capitolato?",
    "Descrivi il progetto.",
    "Cosa è utile indicare.",
    "Tempi proporzionati al contesto.",
    "Invia richiesta"
  ])
});

const expectedRails = Object.freeze({
  "index.html": Object.freeze([["home-problems", 4], ["home-projects", 3]]),
  "chi-siamo.html": Object.freeze([]),
  "configuratori-3d-2d.html": Object.freeze([["configurator-scenarios", 4], ["configurator-sectors", 5]]),
  "configuratori-ecommerce.html": Object.freeze([["ecommerce-needs", 4]]),
  "software-cpq-portali-commerciali.html": Object.freeze([["cpq-modules", 9]]),
  "planner-configuratori-arredamento.html": Object.freeze([["planner-scenarios", 4]]),
  "automazioni-ai-business.html": Object.freeze([["automation-uses", 9]]),
  "contattaci.html": Object.freeze([]),
  "privacy-policy.html": Object.freeze([]),
  "termini-condizioni.html": Object.freeze([])
});

const expectedRailImages = Object.freeze({
  "index.html": Object.freeze({ "home-problems": 4, "home-projects": 3 }),
  "configuratori-3d-2d.html": Object.freeze({ "configurator-scenarios": 4, "configurator-sectors": 5 }),
  "configuratori-ecommerce.html": Object.freeze({ "ecommerce-needs": 4 }),
  "software-cpq-portali-commerciali.html": Object.freeze({ "cpq-modules": 9 }),
  "planner-configuratori-arredamento.html": Object.freeze({ "planner-scenarios": 4 }),
  // Task43 adds one owner-approved image to each of the nine existing AI cards.
  "automazioni-ai-business.html": Object.freeze({ "automation-uses": 9 })
});

const institutionalVoiceDestinations = Object.freeze(new Set([
  "index.html",
  "chi-siamo.html",
  "configuratori-3d-2d.html",
  "configuratori-ecommerce.html",
  "software-cpq-portali-commerciali.html",
  "planner-configuratori-arredamento.html",
  "automazioni-ai-business.html",
  "contattaci.html"
]));

const contactServiceOptions = Object.freeze([
  "Configuratore 2D/3D",
  "Configuratore e-commerce",
  "Software CPQ e preventivazione",
  "Portale commerciale o area B2B",
  "Planner o configuratore per arredamento",
  "Automazioni AI",
  "Altro software o portale B2B",
  "Da definire"
]);

const miniProjectOptions = Object.freeze([
  "",
  "Configuratore per e-commerce",
  "Portale di configurazione per commerciali",
  "Configuratore CPQ",
  "Configuratore / planner per arredamento",
  "Da definire"
]);

function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

function run(command, args, options = {}) {
  const encoding = Object.prototype.hasOwnProperty.call(options, "encoding")
    ? options.encoding
    : "utf8";
  const result = spawnSync(command, args, {
    cwd: root,
    shell: false,
    encoding,
    maxBuffer,
    windowsHide: true,
    stdio: options.stdio ?? "pipe"
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const stderr = Buffer.isBuffer(result.stderr) ? result.stderr.toString("utf8") : result.stderr;
    throw new Error(`${command} ${args.join(" ")} failed (${result.status}):\n${stderr ?? ""}`);
  }
  return result;
}

function gitBlob(relativePath) {
  return readGitBlobBuffer(BASE_COMMIT, relativePath, root).buffer;
}

function gitBlobObjectId(relativePath) {
  return resolveGitBlobObjectId(BASE_COMMIT, relativePath, root);
}

function cleanFilteredObjectId(relativePath, sourcePath) {
  return hashFileWithGitFilters(relativePath, sourcePath, root);
}

function buildFromAbsentOutput() {
  fs.rmSync(outputRoot, { recursive: true, force: true });
  assert.equal(fs.existsSync(outputRoot), false, "_site must be absent before each build");
  run(process.execPath, [eleventyCli], { stdio: "inherit" });
  assert.equal(fs.statSync(outputRoot).isDirectory(), true, "Eleventy did not create _site");
}

function listFiles(directory, prefix = "") {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const relativePath = path.posix.join(prefix, entry.name);
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(absolutePath, relativePath));
    else if (entry.isFile()) files.push(relativePath);
    else throw new Error(`Unexpected non-file output entry: ${relativePath}`);
  }
  return files;
}

function inventory() {
  const rows = canonicalPathSort(listFiles(outputRoot)).map((relativePath) => {
    const bytes = fs.readFileSync(path.join(outputRoot, ...relativePath.split("/")));
    return { path: relativePath, size: bytes.length, sha256: sha256(bytes) };
  });
  const aggregate = sha256(Buffer.from(rows.map((row) => `${row.path}\0${row.size}\0${row.sha256}`).join("\n"), "utf8"));
  return { rows, aggregate };
}

function normalizeSpace(value) {
  return value.replace(/\r\n?/g, "\n").replace(/\s+/g, " ").trim();
}

function canonicalMarkup(value) {
  return canonicalizeHtmlContractMarkup(value);
}

function stripMarkup(value) {
  return canonicalizeRenderedText(
    value
      .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
      .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
      // Inline emphasis does not insert spaces before punctuation in the DOM.
      .replace(/<\/?span\b[^>]*>/gi, "")
      .replace(/<[^>]+>/g, " ")
  );
}

assert.equal(stripMarkup('Meglio il <span class="gradient-text">3D</span>?'), "Meglio il 3D?");
assert.equal(stripMarkup("<p>Uno.</p><p>Due.</p>"), "Uno. Due.");
assert.notEqual(stripMarkup("<span>3D</span>?"), stripMarkup("<span>2D</span>?"));

function firstMatch(html, regex, label) {
  const match = html.match(regex);
  assert.ok(match, `Missing ${label}`);
  return match[1] ?? match[0];
}

function attribute(tag, name) {
  const match = tag.match(new RegExp(`\\b${name}\\s*=\\s*(["'])([\\s\\S]*?)\\1`, "i"));
  return match ? canonicalizeRenderedText(match[2]) : null;
}

function tags(html, name) {
  return [...html.matchAll(new RegExp(`<${name}\\b[\\s\\S]*?>`, "gi"))].map((match) => match[0]);
}

function metaContent(html, attributeName, attributeValue) {
  const tag = tags(html, "meta").find((candidate) => (attribute(candidate, attributeName) ?? "").toLowerCase() === attributeValue.toLowerCase());
  assert.ok(tag, `Missing meta ${attributeName}=${attributeValue}`);
  return attribute(tag, "content");
}

function linkHref(html, relation) {
  const tag = tags(html, "link").find((candidate) => (attribute(candidate, "rel") ?? "").toLowerCase() === relation.toLowerCase());
  assert.ok(tag, `Missing link rel=${relation}`);
  return attribute(tag, "href");
}

function jsonLd(html) {
  return [...html.matchAll(/<script\s+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((match) => JSON.parse(match[1]));
}

function topLevelSchemaNodes(html) {
  return jsonLd(html).flatMap((document) => Array.isArray(document["@graph"]) ? document["@graph"] : [document]);
}

function headings(html) {
  return [...html.matchAll(/<(h[1-6])\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((match) => ({
    level: Number(match[1].slice(1)),
    text: stripMarkup(match[2])
  }));
}

function anchors(html) {
  return [...html.matchAll(/<a\b[\s\S]*?<\/a>/gi)].map((match) => canonicalMarkup(match[0]));
}

function linkPairs(html) {
  return [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)].map((match) => ({
    href: attribute(match[1], "href"),
    text: stripMarkup(match[2])
  }));
}

function formById(html, id, label) {
  return firstMatch(html, new RegExp(`(<form\\b(?=[^>]*\\bid=["']${id}["'])[^>]*>[\\s\\S]*?<\\/form>)`, "i"), label);
}

function openingTag(markup, name, label) {
  return firstMatch(markup, new RegExp(`(<${name}\\b[^>]*>)`, "i"), label);
}

function controlById(markup, name, id, label) {
  return firstMatch(markup, new RegExp(`(<${name}\\b(?=[^>]*\\bid=["']${id}["'])[^>]*>)`, "i"), label);
}

function assertAttributeValue(tag, name, expected, label) {
  assert.equal(attribute(tag, name), expected, `${label}: ${name} mismatch`);
}

function scripts(html) {
  return [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].map((match) => {
    const source = match[1].match(/\bsrc=["']([^"']+)["']/i);
    return source ? { source: source[1] } : { inline: normalizeSpace(match[2]) };
  });
}

function cspDirectives(html) {
  const csp = metaContent(html, "http-equiv", "Content-Security-Policy");
  const directives = {};
  for (const rawDirective of csp.split(";")) {
    const tokens = rawDirective.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const [name, ...values] = tokens;
    assert.equal(Object.prototype.hasOwnProperty.call(directives, name), false, `Duplicate CSP directive: ${name}`);
    directives[name] = [...new Set(values)].sort();
  }
  return directives;
}

function sourceList(value) {
  return value.split(/\s+/).filter(Boolean).sort();
}

function assertHardenedCsp(html, route) {
  const label = route.publicUrl;
  const directives = cspDirectives(html);
  const shared = {
    "default-src": sourceList("'self'"),
    "base-uri": sourceList("'self'"),
    "form-action": sourceList("'self'"),
    "object-src": sourceList("'none'")
  };
  const expected = route.profile === "configurator"
    ? {
        ...shared,
        "img-src": sourceList("'self' data: blob: https://assets.babylonjs.com https://api.qrserver.com https://www.google-analytics.com https://www.googleadservices.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net"),
        "media-src": sourceList("'self' blob:"),
        "script-src": sourceList("'self' 'unsafe-inline' https://www.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://pagead2.googlesyndication.com https://cdn.jsdelivr.net https://cdn.babylonjs.com https://cdnjs.cloudflare.com"),
        "style-src": sourceList("'self' 'unsafe-inline'"),
        "font-src": sourceList("'self' data:"),
        "frame-src": sourceList("https://www.googletagmanager.com"),
        "connect-src": sourceList("'self' data: blob: https://www.googletagmanager.com https://www.google-analytics.com https://region1.google-analytics.com https://region1.analytics.google.com https://cdn.babylonjs.com https://assets.babylonjs.com https://immersive-web.github.io https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://www.googleadservices.com https://www.google.com/ccm/collect https://www.google.com/pagead/1p-conversion/17512988470/"),
        "worker-src": sourceList("'self' blob:")
      }
    : {
        ...shared,
        "img-src": sourceList("'self' data: https://www.google-analytics.com https://www.googleadservices.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net"),
        "script-src": sourceList("'self' 'unsafe-inline' https://www.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://pagead2.googlesyndication.com"),
        "style-src": sourceList("'self' 'unsafe-inline'"),
        "font-src": sourceList("'self' data:"),
        "frame-src": sourceList((route.publicUrl === "/configuratori-ecommerce" ? "'self' " : "") + "https://www.googletagmanager.com"),
        "connect-src": sourceList("'self' https://www.googletagmanager.com https://www.google-analytics.com https://region1.google-analytics.com https://region1.analytics.google.com https://pagead2.googlesyndication.com https://googleads.g.doubleclick.net https://www.google.com https://google.com https://www.googleadservices.com https://googleadservices.com")
      };
  assert.deepEqual(directives, expected, `${label}: CSP differs from the exact route profile allowlist`);
  return directives;
}

function visibleFaq(html) {
  return [...html.matchAll(/<details\b[^>]*class=["'][^"']*faq-item[^"']*["'][^>]*>\s*<summary[^>]*>([\s\S]*?)<\/summary>\s*<div\b[^>]*class=["'][^"']*faq-item__answer[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*<\/details>/gi)].map((match) => ({
    question: stripMarkup(match[1]),
    answer: stripMarkup(match[2])
  }));
}

function assertSchemaHasNoInventedCommercialProof(value, location = "schema") {
  if (Array.isArray(value)) {
    value.forEach((entry, index) => assertSchemaHasNoInventedCommercialProof(entry, `${location}[${index}]`));
    return;
  }
  if (!value || typeof value !== "object") return;
  const forbiddenKeys = new Set(["price", "pricerange", "review", "aggregaterating", "ratingvalue"]);
  for (const [key, entry] of Object.entries(value)) {
    assert.equal(forbiddenKeys.has(key.toLowerCase()), false, `Forbidden invented commercial proof at ${location}.${key}`);
    assertSchemaHasNoInventedCommercialProof(entry, `${location}.${key}`);
  }
}

function assertSchemaShape(route, documents, nodes) {
  for (const document of documents) {
    assert.equal(document["@context"], "https://schema.org", `${route.publicUrl}: JSON-LD @context must be https://schema.org`);
  }

  for (const node of nodes) {
    if (node["@type"] === "Organization") {
      assert.equal(node["@id"], "https://solvex-ai3d.com/#organization", `${route.publicUrl}: Organization ID mismatch`);
      assert.equal(node.name, "SolveX AI3D", `${route.publicUrl}: Organization name mismatch`);
      assert.equal(node.url, "https://solvex-ai3d.com", `${route.publicUrl}: Organization URL mismatch`);
      assert.equal(node.logo?.url, "https://solvex-ai3d.com/logo-112.png", `${route.publicUrl}: Organization logo mismatch`);
    }

    if (node["@type"] === "WebSite") {
      assert.equal(node.url, "https://solvex-ai3d.com", `${route.publicUrl}: WebSite URL mismatch`);
      assert.equal(node.name, "SolveX AI3D", `${route.publicUrl}: WebSite name mismatch`);
      assert.equal(node.publisher?.["@id"], "https://solvex-ai3d.com/#organization", `${route.publicUrl}: WebSite publisher mismatch`);
    }

    if (["AboutPage", "ContactPage", "WebPage"].includes(node["@type"])) {
      assert.equal(node.url, route.canonical, `${route.publicUrl}: ${node["@type"]} URL mismatch`);
      assert.ok(typeof node.name === "string" && node.name.length > 0, `${route.publicUrl}: ${node["@type"]} name missing`);
      if (["AboutPage", "ContactPage"].includes(node["@type"])) {
        assert.equal(node.about?.["@id"], "https://solvex-ai3d.com/#organization", `${route.publicUrl}: ${node["@type"]} organization reference mismatch`);
      }
    }

    if (node["@type"] === "Service") {
      assert.equal(node.url, route.canonical, `${route.publicUrl}: Service URL mismatch`);
      assert.equal(node.provider?.["@id"], "https://solvex-ai3d.com/#organization", `${route.publicUrl}: Service provider mismatch`);
      assert.equal(node.areaServed, "IT", `${route.publicUrl}: Service areaServed mismatch`);
      assert.ok(typeof node.name === "string" && node.name.length > 0, `${route.publicUrl}: Service name missing`);
      assert.ok(typeof node.serviceType === "string" && node.serviceType.length > 0, `${route.publicUrl}: Service type missing`);
      assert.ok(typeof node.description === "string" && node.description.length > 0, `${route.publicUrl}: Service description missing`);
    }

    if (node["@type"] === "BreadcrumbList") {
      assert.ok(Array.isArray(node.itemListElement) && node.itemListElement.length >= 2, `${route.publicUrl}: breadcrumb schema is incomplete`);
      node.itemListElement.forEach((item, index) => {
        assert.equal(item["@type"], "ListItem", `${route.publicUrl}: breadcrumb item type mismatch`);
        assert.equal(item.position, index + 1, `${route.publicUrl}: breadcrumb positions must be sequential`);
        assert.ok(typeof item.name === "string" && item.name.length > 0, `${route.publicUrl}: breadcrumb item name missing`);
        assert.ok(typeof item.item === "string" && item.item.startsWith("https://solvex-ai3d.com"), `${route.publicUrl}: breadcrumb item URL must be production-local`);
      });
      assert.equal(node.itemListElement.at(-1).item, route.canonical, `${route.publicUrl}: breadcrumb final URL mismatch`);
    }
  }

  assert.equal(nodes.some((node) => node["@type"] === "Person"), false, `${route.publicUrl}: Person schema is forbidden`);

  const faqNode = nodes.find((node) => node["@type"] === "FAQPage");
  if (faqNode) {
    assert.ok(Array.isArray(faqNode.mainEntity) && faqNode.mainEntity.length > 0, `${route.publicUrl}: FAQ schema items missing`);
    for (const item of faqNode.mainEntity) {
      assert.equal(item["@type"], "Question", `${route.publicUrl}: FAQ item must be a Question`);
      assert.equal(item.acceptedAnswer?.["@type"], "Answer", `${route.publicUrl}: FAQ acceptedAnswer must be an Answer`);
      assert.ok(typeof item.name === "string" && item.name.length > 0, `${route.publicUrl}: FAQ question missing`);
      assert.ok(typeof item.acceptedAnswer?.text === "string" && item.acceptedAnswer.text.length > 0, `${route.publicUrl}: FAQ answer missing`);
    }
  }
}

function mainMarkupForRoute(html, route) {
  return route.legal
    ? firstMatch(html, /<section\b[^>]*role=["']main["'][^>]*>([\s\S]*?)<\/section>/i, `${route.publicUrl} legal main`)
    : firstMatch(html, /<main\b[^>]*>([\s\S]*?)<\/main>/i, `${route.publicUrl} main`);
}

function assertHeadingOrder(html, route) {
  const mainMarkup = mainMarkupForRoute(html, route);
  const outline = headings(mainMarkup);
  assert.ok(outline.length > 0, `${route.publicUrl}: no headings`);
  assert.equal(outline[0].level, 1, `${route.publicUrl}: first main heading is not H1`);
  assert.equal(outline.filter((heading) => heading.level === 1).length, 1, `${route.publicUrl}: main must contain one H1`);
  for (let index = 1; index < outline.length; index += 1) {
    assert.ok(outline[index].level <= outline[index - 1].level + 1, `${route.publicUrl}: heading level jumps from H${outline[index - 1].level} to H${outline[index].level}`);
  }
}

function assertLegalContract(route, outputHtml) {
  outputHtml = beforeDocs50(route.destination.startsWith("privacy") ? "src/privacy-policy.njk" : "src/termini-condizioni.njk", outputHtml);
  outputHtml = beforeConsent50LegalHtml(outputHtml);
  outputHtml = route.destination.startsWith("privacy") ? beforePrivacy40Html(outputHtml) : beforeNonvisual40('src/termini-condizioni.njk',outputHtml);
  const baselineHtml = gitBlob(route.baseline).toString("utf8");
  const sectionId = route.destination.startsWith("privacy") ? "privacy-content" : "terms-content";
  const outputSection = firstMatch(outputHtml, new RegExp(`<section\\b[^>]*id=["']${sectionId}["'][^>]*>([\\s\\S]*?)<\\/section>`, "i"), `${sectionId} output`);
  const baselineSection = firstMatch(baselineHtml, new RegExp(`<section\\b[^>]*id=["']${sectionId}["'][^>]*>([\\s\\S]*?)<\\/section>`, "i"), `${sectionId} baseline`);

  assert.equal(stripMarkup(outputSection), stripMarkup(baselineSection), `${route.publicUrl}: legal text or date changed`);
  assert.equal(canonicalMarkup(outputSection), canonicalMarkup(baselineSection), `${route.publicUrl}: legal section markup or structure changed`);
  assert.deepEqual(headings(outputSection), headings(baselineSection), `${route.publicUrl}: legal headings changed`);
  assert.deepEqual(anchors(outputSection), anchors(baselineSection), `${route.publicUrl}: legal links changed`);
  assert.deepEqual(jsonLd(outputHtml), jsonLd(baselineHtml), `${route.publicUrl}: legal JSON-LD changed`);
  assertHardenedCsp(outputHtml, route);
  assert.equal(metaContent(outputHtml, "name", "description"), metaContent(baselineHtml, "name", "description"), `${route.publicUrl}: legal description changed`);
  assert.equal(metaContent(outputHtml, "name", "keywords"), metaContent(baselineHtml, "name", "keywords"), `${route.publicUrl}: legal keywords changed`);

  for (const marker of ["gtag('consent','default'", "window.__persistAdParams=function"] ) {
    const outputScript = scripts(outputHtml).find((entry) => entry.inline?.includes(marker));
    const baselineScript = scripts(baselineHtml).find((entry) => entry.inline?.includes(marker));
    assert.ok(outputScript && baselineScript, `${route.publicUrl}: legal measurement script missing (${marker})`);
    assert.equal(beforeLegacyHostGuard36(outputScript.inline), baselineScript.inline, `${route.publicUrl}: legal measurement unchanged except exact task36 host guards (${marker})`);
  }
}

function shellMarkup(html, route) {
  const header = firstMatch(html, /(<header\b[\s\S]*?<\/header>)/i, `${route.publicUrl} header`);
  const footer = siteFooter46(html, route.publicUrl);
  return `${header}\n${footer}`;
}

function assertGeneratedPageContract(route, html) {
  const title = stripMarkup(firstMatch(html, /<title>([\s\S]*?)<\/title>/i, `${route.publicUrl} title`));
  assert.equal(title, route.title, `${route.publicUrl}: title mismatch`);
  assert.equal(linkHref(html, "canonical"), route.canonical, `${route.publicUrl}: canonical mismatch`);
  assert.equal(metaContent(html, "name", "robots").replace(/\s+/g, ""), "index,follow", `${route.publicUrl}: robots must be index,follow`);
  assert.equal(metaContent(html, "name", "description"), expectedDescriptions[route.destination], `${route.publicUrl}: description differs from the independent contract`);
  assert.ok(metaContent(html, "property", "og:title"), `${route.publicUrl}: Open Graph title missing`);
  assert.ok(metaContent(html, "property", "og:description"), `${route.publicUrl}: Open Graph description missing`);
  assert.equal(metaContent(html, "property", "og:url"), route.canonical, `${route.publicUrl}: Open Graph URL mismatch`);
  assert.ok(metaContent(html, "property", "og:image").startsWith("https://solvex-ai3d.com/"), `${route.publicUrl}: Open Graph image must be production-local`);
  assert.ok(metaContent(html, "name", "twitter:card"), `${route.publicUrl}: Twitter card missing`);
  assert.ok(metaContent(html, "name", "twitter:title"), `${route.publicUrl}: Twitter title missing`);
  assert.ok(metaContent(html, "name", "twitter:description"), `${route.publicUrl}: Twitter description missing`);

  const pageH1 = headings(html).filter((heading) => heading.level === 1);
  assert.equal(pageH1.length, 1, `${route.publicUrl}: document must contain one H1`);
  assert.equal(pageH1[0].text, route.h1, `${route.publicUrl}: H1 mismatch`);
  assertHeadingOrder(html, route);

  const schemaDocuments = jsonLd(html);
  const schemaNodes = schemaDocuments.flatMap((document) => Array.isArray(document["@graph"]) ? document["@graph"] : [document]);
  const schemaTypes = schemaNodes.map((node) => node["@type"]).sort();
  assert.deepEqual(schemaTypes, [...route.schemaTypes].sort(), `${route.publicUrl}: schema types mismatch`);
  schemaDocuments.forEach((document) => assertSchemaHasNoInventedCommercialProof(document));
  assertSchemaShape(route, schemaDocuments, schemaNodes);

  const mainMarkup = mainMarkupForRoute(html, route);
  const visibleFaqItems = visibleFaq(mainMarkup);
  if (route.hasFaq) {
    assert.deepEqual(visibleFaqItems.map((item) => item.question), expectedFaqQuestions[route.destination], `${route.publicUrl}: visible FAQ questions differ from contract`);
  } else {
    assert.equal(visibleFaqItems.length, 0, `${route.publicUrl}: unexpected FAQ block`);
  }
  if (route.schemaTypes.includes("FAQPage")) {
    const faqNode = schemaNodes.find((node) => node["@type"] === "FAQPage");
    const schemaFaqItems = faqNode.mainEntity.map((item) => ({
      question: canonicalizeRenderedText(item.name),
      answer: canonicalizeRenderedText(item.acceptedAnswer.text)
    }));
    assert.deepEqual(schemaFaqItems, visibleFaqItems, `${route.publicUrl}: FAQ schema differs from visible FAQ`);
  }

  if (route.publicUrl !== "/") {
    assert.match(html, /<nav\b[^>]*class=["'][^"']*breadcrumb[^"']*["'][^>]*aria-label=["']Percorso["']/i, `${route.publicUrl}: visible breadcrumb missing`);
    assert.match(html, /<li\b[^>]*aria-current=["']page["'][^>]*>/i, `${route.publicUrl}: breadcrumb current item missing`);
  }

  const shell = shellMarkup(html, route);
  const header = firstMatch(html, /(<header\b[\s\S]*?<\/header>)/i, `${route.publicUrl} header`);
  const footer = siteFooter46(html, route.publicUrl);
  const headerPairs = linkPairs(header);
  const footerPairs = linkPairs(footer);
  for (const [href, label] of expectedHeaderLinks) {
    assert.ok(headerPairs.some((link) => link.href === href && link.text.includes(label)), `${route.publicUrl}: header link missing or changed: ${label} -> ${href}`);
  }
  assert.ok(headerPairs.every((link) => allowedHeaderHrefs.has(link.href)), `${route.publicUrl}: unexpected header link`);
  assert.ok(footerPairs.every((link) => allowedFooterHrefs.has(link.href)), `${route.publicUrl}: unexpected footer link`);
  for (const [href, label] of expectedFooterLinks) {
    assert.ok(footerPairs.some((link) => link.href === href && link.text.startsWith(label)), `${route.publicUrl}: footer link missing or changed: ${label} -> ${href}`);
  }
  assert.doesNotMatch(shell, /Chatbot AI|Siti Custom|Software Custom/i, `${route.publicUrl}: retired offer appears in new navigation`);
  assert.match(header, /<details\b[^>]*data-site-menu[^>]*>[\s\S]*?<summary\b[^>]*aria-controls=["']site-menu-overlay["'][^>]*>/i, `${route.publicUrl}: native full-screen menu contract missing`);
  assert.match(header, /id=["']site-menu-overlay["']/i, `${route.publicUrl}: menu overlay missing`);
  assert.equal((header.match(/<summary\b/gi) ?? []).length, 1, `${route.publicUrl}: exactly one persistent menu control required`);
  assert.match(header, /<summary\b[^>]*aria-label=["']Apri il menu principale["']/i, `${route.publicUrl}: accessible native menu name missing`);
  assert.doesNotMatch(header, /data-menu-close|site-navigation__trigger-label|>\s*(?:Menu|Chiudi)\s*</i, `${route.publicUrl}: duplicate or moving menu control returned`);
  assert.equal((header.match(/data-site-menu\b/gi) ?? []).length, 1, `${route.publicUrl}: menu must be unique`);
  assert.doesNotMatch(header, /site-navigation__(?:number|arrow)/i, `${route.publicUrl}: decorative menu numbering or arrows returned`);
  assert.equal((header.match(/class=["'][^"']*site-navigation__link-copy[^"']*["']/gi) ?? []).length, 5, `${route.publicUrl}: menu solution descriptions missing`);
  assert.equal((header.match(/<svg\b[^>]*aria-hidden=["']true["']/gi) ?? []).length >= 5, true, `${route.publicUrl}: local SVG shell icons missing`);
  const secondaryList = firstMatch(header, /(<ul\b[^>]*class=["'][^"']*site-navigation__secondary-links[^"']*["'][^>]*>[\s\S]*?<\/ul>)/i, `${route.publicUrl} secondary menu`);
  assert.equal((secondaryList.match(/<li\b/g) ?? []).length, 4, `${route.publicUrl}: secondary menu must expose four links`);
  assert.doesNotMatch(shell, /brand__name[\s\S]{0,80}<strong\b/i, `${route.publicUrl}: AI3D must not receive separate brand emphasis`);
  assert.equal(linkPairs(header).filter((link) => link.href === "/contattaci#contatti" && link.text.includes("Richiedi un preventivo")).length, 2, `${route.publicUrl}: exact header and menu quote CTA`);
  assertPublicLinkExtensions50(route.publicUrl, html);

  assertHardenedCsp(html, route);
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc=["'][^"']*(?:chatbot|apexcharts|font-awesome)[^"']*["']/i, `${route.publicUrl}: forbidden runtime script`);
  assert.doesNotMatch(html, /<link\b[^>]*\bhref=["'][^"']*(?:chatbot|font-awesome|cdnjs\.cloudflare)[^"']*["']/i, `${route.publicUrl}: forbidden stylesheet or font asset`);
  assert.doesNotMatch(html, /<script\b[^>]*\bsrc=["'][^"']*(?:googletagmanager|google-analytics|googleadservices|doubleclick)[^"']*["']/i, `${route.publicUrl}: Google script requested before consent`);
  assert.doesNotMatch(html, /<link\b[^>]*\brel=["'](?:preconnect|dns-prefetch)["'][^>]*\bhref=["'][^"']*(?:google|doubleclick)[^"']*["']/i, `${route.publicUrl}: Google connection hint before consent`);
  assert.doesNotMatch(html, /<link\b[^>]*\bhref=["'][^"']*(?:google|doubleclick)[^"']*["'][^>]*\brel=["'](?:preconnect|dns-prefetch)["']/i, `${route.publicUrl}: Google connection hint before consent`);
  assert.equal((html.match(/id=["']root["']/gi) ?? []).length, 0, `${route.publicUrl}: chatbot root present`);
  assert.equal((html.match(/\/js\/cookie-banner\.js/g) ?? []).length, 1, `${route.publicUrl}: cookie loader duplicated or missing`);
  assert.equal((html.match(/src="\/js\/consent-basic50\.js"/g) ?? []).length, 1, `${route.publicUrl}: one local consent50 controller`);
  assert.equal((html.match(/\/js\/site-shell\.js/g) ?? []).length, 1, `${route.publicUrl}: shell script duplicated or missing`);
  assert.equal((html.match(/\/js\/ga-autotrack\.js/g) ?? []).length, 1, `${route.publicUrl}: autotrack duplicated or missing`);

  const measurementMode = route.measurementMode ?? "legacy-direct";
  const consentIndex = html.search(/gtag\(['"]consent['"],\s*['"]default['"]/i);
  assert.ok(consentIndex >= 0, `${route.publicUrl}: denied-consent bootstrap missing`);
  for (const consentKey of ["ad_storage", "ad_user_data", "ad_personalization", "analytics_storage"]) {
    assert.match(html, new RegExp(`${consentKey}\\s*:\\s*['"]denied['"]`), `${route.publicUrl}: ${consentKey} is not denied by default`);
  }

  if (measurementMode === "gtm-verified") {
    assert.equal((html.match(/GTM-MBBDZZFT/g) ?? []).length, 1, `${route.publicUrl}: GTM container must appear exactly once`);
    assert.equal((html.match(/gtag\/js\?id=G-VW0JHKW0ZW/g) ?? []).length, 0, `${route.publicUrl}: legacy loader must be absent in gtm-verified mode`);
    assert.ok(consentIndex < html.indexOf('src="/js/consent-basic50.js"'), `${route.publicUrl}: denied default must precede the consent-gated loader`);
    assert.match(html, /data-measurement-mode="gtm-verified"[^>]*data-gtm-id="GTM-MBBDZZFT"/, `${route.publicUrl}: original container behind basic50 gate`);
    assert.doesNotMatch(html, /googletagmanager\.com\/gtm\.js/, `${route.publicUrl}: eager inline GTM loader must be absent`);
    const orderedScripts = [
      "/js/site-shell.js",
      "/js/ad-attribution-consent.js",
      "/js/cookie-banner.js",
      "/js/netlify-lead-form.js",
      route.profile === "configurator" ? "/js/configuratori-3d-2d.js" : route.formProfile === "service-demo" ? "/js/service-demo-form.js" : "/js/contattaci.js",
      "/js/ga-autotrack.js"
    ];
    let previousIndex = -1;
    for (const source of orderedScripts) {
      const index = html.indexOf(`src="${source}"`);
      assert.ok(index > previousIndex, `${route.publicUrl}: script order mismatch at ${source}`);
      assert.equal((html.match(new RegExp(source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g")) ?? []).length, 1, `${route.publicUrl}: script must appear once: ${source}`);
      previousIndex = index;
    }
  } else {
    assert.equal((html.match(/gtag\/js\?id=G-VW0JHKW0ZW/g) ?? []).length, 0, `${route.publicUrl}: category loader resides in the single local controller`);
    assert.equal(html.includes("GTM-"), false, `${route.publicUrl}: GTM container forbidden in legacy-direct mode`);
    assert.ok(consentIndex < html.indexOf('src="/js/consent-basic50.js"'), `${route.publicUrl}: default consent must precede loader`);
    assert.match(html, /data-measurement-mode="legacy-direct" data-ga4-id="G-VW0JHKW0ZW" data-ads-id="AW-17512988470"/, `${route.publicUrl}: original legacy destinations behind separate category loaders`);
    assert.doesNotMatch(html, /\/js\/(?:ad-attribution-consent|netlify-lead-form|contattaci|configuratori-3d-2d)\.js/i, `${route.publicUrl}: lead runtime leaked into legacy-direct page`);
  }

  if (route.profile === "configurator") {
    const dependencyOrder = [
      "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js",
      "https://cdn.babylonjs.com/babylon.js",
      "https://cdn.babylonjs.com/loaders/babylon.glTF2FileLoader.js",
      "https://cdn.jsdelivr.net/npm/@google/model-viewer@3/dist/model-viewer.min.js"
    ];
    let previousIndex = -1;
    for (const source of dependencyOrder) {
      const index = html.indexOf(source);
      assert.ok(index > previousIndex, `${route.publicUrl}: 3D dependency order mismatch at ${source}`);
      assert.equal(html.split(source).length - 1, 1, `${route.publicUrl}: 3D dependency must appear once: ${source}`);
      previousIndex = index;
    }
    assert.match(html, /<canvas\b[^>]*id=["']renderCanvas["']/i, `${route.publicUrl}: render canvas missing`);
    const modelViewer = firstMatch(html, /(<model-viewer\b[^>]*>)/i, `${route.publicUrl} model-viewer`);
    assertAttributeValue(modelViewer, "id", "ar-bridge", `${route.publicUrl} model-viewer`);
    assertAttributeValue(modelViewer, "src", "./assets/iphone_16_pro_configuratore_3d.glb", `${route.publicUrl} model-viewer`);
    assertAttributeValue(modelViewer, "ar-modes", "webxr scene-viewer quick-look", `${route.publicUrl} model-viewer`);
    assertAttributeValue(modelViewer, "crossorigin", "anonymous", `${route.publicUrl} model-viewer`);
    assert.match(modelViewer, /\sar(?:\s|>)/i, `${route.publicUrl}: model-viewer AR flag missing`);
    assert.match(modelViewer, /\scamera-controls(?:\s|>)/i, `${route.publicUrl}: model-viewer camera controls missing`);
    assert.equal((html.match(/iphone_16_pro_configuratore_3d\.glb/g) ?? []).length, 1, `${route.publicUrl}: GLB reference must appear once`);
    assert.equal(metaContent(html, "http-equiv", "Permissions-Policy"), "accelerometer=(self), gyroscope=(self), magnetometer=(self), xr-spatial-tracking=(self)", `${route.publicUrl}: 3D Permissions-Policy changed`);
    assert.doesNotMatch(html, /ApexCharts|stats-chart|logos-carousel/i, `${route.publicUrl}: removed chart or logo carousel returned`);
    const legacySectionOrder = ["intro-benefits", "settori-3d", "configuratore", "social-proof", "demo-form", "why-choose", "faq-configuratori"]
      .map((id) => html.indexOf(`id="${id}"`));
    assert.ok(legacySectionOrder.every((index) => index >= 0), `${route.publicUrl}: a required legacy section anchor is missing`);
    assert.deepEqual([...legacySectionOrder].sort((a, b) => a - b), legacySectionOrder, `${route.publicUrl}: legacy section order changed`);
    for (const assetPath of approvedLegacyCardAssetPaths) {
      const mapping = media50r1.edits['src/configuratori-3d-2d.njk'].find(edit => edit.before.includes(assetPath));
      const id = mapping?.after.match(/cards\["([^"]+)"\]/)?.[1];
      assert.ok(id && html.includes(`/assets/media-local50r1/${id}-900.webp`), `${route.publicUrl}: approved legacy card remapped locally: ${assetPath}`);
    }
  } else {
    assert.doesNotMatch(html, /<model-viewer\b|\.glb(?:[?"'])|babylon|ApexCharts/i, `${route.publicUrl}: heavy visual runtime leaked into non-configurator page`);
  }

  const visibleText = stripMarkup(mainMarkup);
  assert.doesNotMatch(visibleText, /nei test (?:della|di questa) task|una rappresentazione HTML\/CSS|helper preservat/i, `${route.publicUrl}: internal QA copy must not be published`);
  assert.doesNotMatch(html, /class=["'][^"']*(?:card__index|visual-card__index|site-navigation__number|flow-step)[^"']*["']/i, `${route.publicUrl}: decorative numbering or retired flow step returned`);
  for (const marker of requiredContent[route.destination] ?? []) {
    // Presence markers are semantic; redundant labels need not retain title case.
    assert.ok(visibleText.toLocaleLowerCase("it").includes(marker.toLocaleLowerCase("it")), `${route.publicUrl}: required content missing: ${marker}`);
  }
  assert.doesNotMatch(visibleText, /\b(?:Raccontami|Parlami|Contattami|Valutiamo il tuo progetto)\b/i, `${route.publicUrl}: retired personal CTA found`);
  if (institutionalVoiceDestinations.has(route.destination)) {
    assert.doesNotMatch(visibleText, /\b(?:io|mi|mio|mia|miei|mie|seguo|coordino|coinvolgo)\b/i, `${route.publicUrl}: first-person singular voice found`);
    assert.doesNotMatch(visibleText, /\bSam\b/i, `${route.publicUrl}: personal name must not appear in marketing main content`);
  }

  const expectedRouteRails = expectedRails[route.destination];
  const railCount = (html.match(/data-visual-card-rail\b/g) ?? []).length;
  assert.equal(railCount, expectedRouteRails.length, `${route.publicUrl}: visual rail count mismatch`);
  if (railCount > 0) {
    assert.equal((html.match(/data-visual-card-rail\b[^>]*role=["']region["'][^>]*aria-label=/g) ?? []).length, railCount, `${route.publicUrl}: labelled rail region missing`);
    assert.equal((html.match(/data-rail-track\b/g) ?? []).length, railCount, `${route.publicUrl}: rail track count mismatch`);
    assert.equal((html.match(/data-rail-controls\b[^>]*\bhidden\b/g) ?? []).length, railCount, `${route.publicUrl}: no-JS rail controls must start hidden`);
    assert.equal((html.match(/data-rail-status\b[^>]*aria-live=["']polite["']/g) ?? []).length, railCount, `${route.publicUrl}: rail live status missing`);
    assert.doesNotMatch(html, /data-visual-card-rail[^>]*(?:autoplay|data-loop)/i, `${route.publicUrl}: rail autoplay or loop forbidden`);
    for (const [id, expectedCards] of expectedRouteRails) {
      const track = firstMatch(html, new RegExp(`(<ol\\b(?=[^>]*\\bid=["']${id}["'])(?=[^>]*\\bdata-rail-track\\b)[^>]*>[\\s\\S]*?<\\/ol>)`, "i"), `${route.publicUrl} rail ${id}`);
      const trackTag = openingTag(track, "ol", `${route.publicUrl} rail ${id} tag`);
      assertAttributeValue(trackTag, "tabindex", "0", `${route.publicUrl} rail ${id}`);
      assert.equal((track.match(/data-rail-card\b/g) ?? []).length, expectedCards, `${route.publicUrl}: ${id} card count mismatch`);
      assert.equal((html.match(new RegExp(`aria-controls=["']${id}["']`, "g")) ?? []).length, 2, `${route.publicUrl}: ${id} must have two labelled arrow controls`);
      assert.doesNotMatch(track, /visual-card__(?:index|arrow)/i, `${route.publicUrl}: ${id} decorative card numbering or arrows returned`);
      const expectedImages = expectedRailImages[route.destination]?.[id] ?? 0;
      const railImages = tags(track, "img");
      assert.equal(railImages.length, expectedImages, `${route.publicUrl}: ${id} image count mismatch`);
      for (const image of railImages) {
        assert.ok(attribute(image, "srcset"), `${route.publicUrl}: ${id} responsive image srcset missing`);
        assert.ok(attribute(image, "sizes"), `${route.publicUrl}: ${id} responsive image sizes missing`);
      }
      const indicatorBlock = firstMatch(html, new RegExp(`id=["']${id}["'][\\s\\S]*?<\\/ol>\\s*(<div\\b[^>]*data-rail-indicators[^>]*>[\\s\\S]*?<\\/div>)`, "i"), `${route.publicUrl} ${id} indicators`);
      assert.equal((indicatorBlock.match(/<span\b/g) ?? []).length, expectedCards, `${route.publicUrl}: ${id} indicator count mismatch`);
    }
  }
  if (route.destination === "automazioni-ai-business.html") {
    assert.doesNotMatch(visibleText, /risultati garantiti|automazioni non supervisionate/i, `${route.publicUrl}: forbidden AI promise`);
    assert.match(visibleText, /non proponiamo[^.]*sostituzione completa delle persone/i, `${route.publicUrl}: human-responsibility disclaimer missing`);
  }
  if (route.destination === "software-cpq-portali-commerciali.html") {
    assert.doesNotMatch(visibleText, /sviluppiamo qualsiasi software/i, `${route.publicUrl}: generic software promise forbidden`);
  }

  if (route.legal) assertLegalContract(route, html);
}

function assertContactFormContract(html) {
  const form = formById(html, "contact-form", "contact form");
  const formTag = openingTag(form, "form", "contact form opening tag");
  assertAttributeValue(formTag, "name", "contact-main", "contact form");
  assertAttributeValue(formTag, "action", "/richiesta-ricevuta.html", "contact form");
  assertAttributeValue(formTag, "method", "POST", "contact form");
  assertAttributeValue(formTag, "data-netlify", "true", "contact form");
  assertAttributeValue(formTag, "netlify-honeypot", "_honey", "contact form");

  const exactHiddenFields = [
    ["form-name", "contact-main"],
    ["lead_source", "contattaci_page"],
    ["lead_id", ""],
    ["gclid", ""],
    ["gbraid", ""],
    ["wbraid", ""]
  ];
  for (const [name, value] of exactHiddenFields) {
    const input = tags(form, "input").find((tag) => attribute(tag, "name") === name);
    assert.ok(input, `contact form: hidden field missing: ${name}`);
    assert.equal(attribute(input, "type"), "hidden", `contact form: ${name} must remain hidden`);
    assert.equal(attribute(input, "value"), value, `contact form: ${name} default value changed`);
  }
  for (const [name, id] of [["gclid", "gclid_field"], ["gbraid", "gbraid_field"], ["wbraid", "wbraid_field"]]) {
    const input = tags(form, "input").find((tag) => attribute(tag, "name") === name);
    assert.equal(attribute(input, "id"), id, `contact form: ${name} field ID changed`);
  }
  const honeypot = tags(form, "input").find((tag) => attribute(tag, "name") === "_honey");
  assert.ok(honeypot, "contact form: honeypot missing");
  assert.equal(attribute(honeypot, "tabindex"), "-1", "contact form: honeypot tabindex changed");

  for (const [name, id] of [["input", "name"], ["input", "email"], ["input", "phone"], ["textarea", "message"], ["input", "privacy"]]) {
    const control = controlById(form, name, id, `contact control ${id}`);
    assertAttributeValue(control, "name", id, `contact control ${id}`);
    if (id !== "phone") assert.match(control, /\brequired\b/i, `contact control ${id}: required missing`);
  }
  for (const id of ["name-error", "email-error", "phone-error", "message-error", "services-error", "privacy-error", "contact-submit-status"]) {
    assert.match(html, new RegExp(`\\bid=["']${id}["']`, "i"), `contact form: error/status node missing: ${id}`);
  }

  const serviceCheckboxes = tags(form, "input")
    .filter((tag) => attribute(tag, "type") === "checkbox" && attribute(tag, "name") === "services[]")
    .map((tag) => attribute(tag, "value"));
  assert.deepEqual(serviceCheckboxes, contactServiceOptions, "contact form: JavaScript service options changed or reordered");
  assert.equal(new Set(serviceCheckboxes).size, serviceCheckboxes.length, "contact form: duplicate JavaScript service option");

  const fallback = firstMatch(form, /(<select\b(?=[^>]*\bid=["']services-fallback-select["'])[^>]*>[\s\S]*?<\/select>)/i, "contact fallback select");
  const fallbackTag = openingTag(fallback, "select", "contact fallback select tag");
  assertAttributeValue(fallbackTag, "name", "services[]", "contact fallback select");
  assert.match(fallbackTag, /\bmultiple\b/i, "contact fallback select: multiple missing");
  assert.match(fallbackTag, /\brequired\b/i, "contact fallback select: required missing");
  const fallbackOptions = [...fallback.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)].map((match) => attribute(match[1], "value"));
  assert.deepEqual(fallbackOptions, contactServiceOptions, "contact form: no-JS service options differ from JavaScript options");
  assert.match(html, /id=["']services-checkbox-group["'][^>]*\bhidden\b/i, "contact form: enhanced checkbox group must start hidden");
  assert.match(html, /<button\b[^>]*type=["']submit["'][^>]*>\s*Invia richiesta\s*<\/button>/i, "contact form: submit label changed");
  for (const id of ["thank-you-modal", "thank-you-title", "close-modal"]) {
    assert.match(html, new RegExp(`\\bid=["']${id}["']`, "i"), `contact form: success modal node missing: ${id}`);
  }
}

// Independent contract oracle for the explicitly authorized four-page delta.
const serviceDemoContracts = [
  ["configuratori-ecommerce", "demo-configuratori-ecommerce", "ecommerce_page", "Configuratore e-commerce", "Descrivi il configuratore e-commerce che vorresti."],
  ["software-cpq-portali-commerciali", "demo-cpq-portali", "cpq_portali_page", "CPQ e portali commerciali", "Descrivi il processo commerciale da semplificare."],
  ["planner-configuratori-arredamento", "demo-planner-arredamento", "planner_arredamento_page", "Planner e configuratore per arredamento", "Descrivi il planner che vorresti."],
  ["automazioni-ai-business", "demo-automazioni-ai", "automazioni_ai_page", "Automazioni AI per processi commerciali", "Descrivi il processo da automatizzare."]
];

function assertServiceDemoContract(html, [page, name, source, service, heading]) {
  const form = formById(html, "service-demo-form", page + " demo");
  const formTag = openingTag(form, "form", page + " demo opening");
  for (const [key, value] of [["name", name], ["method", "POST"], ["action", "/richiesta-ricevuta.html"], ["data-netlify", "true"], ["netlify-honeypot", "_honey"]]) {
    assertAttributeValue(formTag, key, value, page);
  }
  assert.doesNotMatch(formTag, /\bnovalidate\b/i, page + ": native validation must work before helper binding");
  const inputs = tags(form, "input");
  const hidden = [["form-name", name], ["lead_source", source], ["lead_id", ""], ["gclid", ""], ["gbraid", ""], ["wbraid", ""], ["services[]", service], ["project_type", service]];
  for (const [key, value] of hidden) {
    const matches = inputs.filter(tag => attribute(tag, "name") === key);
    assert.equal(matches.length, 1, page + ": hidden field missing or duplicated " + key);
    assertAttributeValue(matches[0], "type", "hidden", page + ": " + key);
    assertAttributeValue(matches[0], "value", value, page + ": " + key);
  }
  const expectedNames = hidden.map(([key]) => key).concat(["_honey", "name", "email", "website", "message", "privacy"]).sort();
  assert.deepEqual(inputs.concat(tags(form, "textarea")).map(tag => attribute(tag, "name")).sort(), expectedNames, page + ": field schema drift");
  for (const key of ["name", "email", "message", "privacy"]) {
    const field = controlById(form, key === "message" ? "textarea" : "input", "sd-" + key, page);
    assertAttributeValue(field, "name", key, page);
    assert.match(field, /\brequired\b/, page + ": required missing");
    assertAttributeValue(field, "aria-describedby", "sd-" + key + "-error", page);
  }
  const privacy = controlById(form, "input", "sd-privacy", page);
  assertAttributeValue(privacy, "type", "checkbox", page);
  assert.doesNotMatch(privacy, /\bchecked\b/, page + ": new privacy must start unchecked");
  assertAttributeValue(controlById(form, "input", "sd-email", page), "type", "email", page);
  assert.doesNotMatch(controlById(form, "input", "sd-website", page), /\brequired\b/);
  assert.equal((html.match(/id="service-demo-form"/g) || []).length, 1);
  assert.equal((html.match(/id="demo-form"/g) || []).length, 1);
  assert.match(html, /class="section-heading" id="demo-form">\s*<span class="section-kicker">Richiesta demo<\/span>/);
  assert.ok(stripMarkup(html).includes(heading), page + ": contextual heading");
  assert.match(form, />Invia richiesta<\/button>/);
  assert.ok(linkPairs(html).some(link => link.href === "#demo-form" && link.text.replace(/[↗↓]/g, "").trim() === "Richiedi una Demo gratuita"), page + ": own-page primary CTA");
  assert.doesNotMatch(html, /thank-you-modal|<canvas|babylon|\/js\/configuratori-3d-2d\.js|[?&](?:success|demo)=1/);
}

function assertConfiguratorFunctionalContract(html) {
  const form = formById(html, "mini-form", "configurator mini form");
  const formTag = openingTag(form, "form", "configurator mini form opening tag");
  assertAttributeValue(formTag, "name", "mini-demo-configuratori", "configurator mini form");
  assertAttributeValue(formTag, "action", "/richiesta-ricevuta.html", "configurator mini form");
  assertAttributeValue(formTag, "method", "POST", "configurator mini form");
  assertAttributeValue(formTag, "data-netlify", "true", "configurator mini form");
  assertAttributeValue(formTag, "netlify-honeypot", "_honey", "configurator mini form");

  const exactHiddenFields = [
    ["form-name", "mini-demo-configuratori"],
    ["lead_source", "configuratori_3d"],
    ["lead_id", ""],
    ["gclid", ""],
    ["gbraid", ""],
    ["wbraid", ""],
    ["services[]", "Configuratori Web 2D/3D"]
  ];
  for (const [name, value] of exactHiddenFields) {
    const input = tags(form, "input").find((tag) => attribute(tag, "name") === name);
    assert.ok(input, `configurator mini form: hidden field missing: ${name}`);
    assert.equal(attribute(input, "type"), "hidden", `configurator mini form: ${name} must remain hidden`);
    assert.equal(attribute(input, "value"), value, `configurator mini form: ${name} value changed`);
  }
  for (const [name, id] of [["gclid", "mini_gclid_field"], ["gbraid", "mini_gbraid_field"], ["wbraid", "mini_wbraid_field"]]) {
    const input = tags(form, "input").find((tag) => attribute(tag, "name") === name);
    assert.equal(attribute(input, "id"), id, `configurator mini form: ${name} field ID changed`);
  }
  const honeypot = tags(form, "input").find((tag) => attribute(tag, "name") === "_honey");
  assert.ok(honeypot, "configurator mini form: honeypot missing");
  for (const [name, id] of [["input", "mf_name"], ["input", "mf_email"], ["select", "mf_project_type"], ["textarea", "mf_msg"], ["input", "mf_privacy"]]) {
    const control = controlById(form, name, id, `configurator mini control ${id}`);
    assert.match(control, /\brequired\b/i, `configurator mini control ${id}: required missing`);
  }
  const website = controlById(form, "input", "mf_website", "configurator mini control mf_website");
  assertAttributeValue(website, "name", "website", "configurator mini control mf_website");
  for (const id of ["mf_name_err", "mf_email_err", "mf_project_type_err", "mf_msg_err", "mf_privacy_err", "mini-submit-status"]) {
    assert.match(html, new RegExp(`\\bid=["']${id}["']`, "i"), `configurator mini form: error/status node missing: ${id}`);
  }
  const projectSelect = firstMatch(form, /(<select\b(?=[^>]*\bid=["']mf_project_type["'])[^>]*>[\s\S]*?<\/select>)/i, "configurator project select");
  const projectOptions = [...projectSelect.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)].map((match) => attribute(match[1], "value"));
  assert.deepEqual(projectOptions, miniProjectOptions, "configurator mini form: project options changed or reordered");

  const colorIds = tags(html, "input").filter((tag) => attribute(tag, "name") === "color").map((tag) => attribute(tag, "id"));
  const backgroundIds = tags(html, "input").filter((tag) => attribute(tag, "name") === "background").map((tag) => attribute(tag, "id"));
  assert.deepEqual(colorIds, ["bianco", "grigio", "bronzo", "nero"], "configurator color controls changed");
  assert.deepEqual(backgroundIds, ["sfondo-nero-bronzo", "sfondo-arancio-nero", "sfondo-nero-blu", "sfondo-nero-viola"], "configurator background controls changed");
  assert.match(html, /class=["'][^"']*color-options[^"']*["']/i, "configurator color-options group missing");
  assert.match(html, /class=["'][^"']*background-options[^"']*["']/i, "configurator background-options group missing");
  controlById(html, "input", "toggle-airpods", "configurator headphones toggle");
  for (const id of ["ar-button", "ar-qr-modal", "qr-code", "thank-you-modal-mini", "thank-you-title-mini", "close-mini-modal"]) {
    assert.match(html, new RegExp(`\\bid=["']${id}["']`, "i"), `configurator functional node missing: ${id}`);
  }
  assert.match(html, /class=["'][^"']*qr-close[^"']*["']/i, "configurator QR close control missing");
}

function localReferences(html) {
  const refs = [];
  for (const match of html.matchAll(/\b(href|src)=["']([^"']+)["']/gi)) {
    refs.push({ attribute: match[1].toLowerCase(), raw: match[2] });
  }
  return refs;
}

function localTarget(fromFile, raw, files) {
  if (!raw || raw.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(raw)) return null;
  const [pathPart] = raw.split(/[?#]/, 1);
  if (!pathPart && raw.startsWith("#")) return { target: fromFile, found: fromFile };
  let target = pathPart.startsWith("/")
    ? pathPart.slice(1)
    : path.posix.normalize(path.posix.join(path.posix.dirname(fromFile), pathPart));
  target = target.replace(/^\.\//, "");
  const candidates = target === "" || target.endsWith("/")
    ? [path.posix.join(target, "index.html")]
    : path.posix.extname(target)
      ? [target]
      : [target, `${target}.html`, path.posix.join(target, "index.html")];
  const found = candidates.find((candidate) => files.has(candidate));
  return { target, found: found ?? null };
}

function missingLinks(files) {
  const fileSet = new Set(files);
  const missing = [];
  for (const file of canonicalPathSort(files.filter((candidate) => candidate.toLowerCase().endsWith(".html")))) {
    const html = fs.readFileSync(path.join(outputRoot, ...file.split("/")), "utf8");
    for (const reference of localReferences(html)) {
      const resolution = localTarget(file, reference.raw, fileSet);
      if (resolution && !resolution.found) missing.push(`${file}|${reference.attribute}|${reference.raw}|${resolution.target}`);
    }
  }
  return canonicalPathSort(missing);
}

function assertLocalFragments(files) {
  const fileSet = new Set(files);
  for (const file of files.filter((candidate) => candidate.toLowerCase().endsWith(".html"))) {
    const html = fs.readFileSync(path.join(outputRoot, ...file.split("/")), "utf8");
    for (const reference of localReferences(html).filter((entry) => entry.attribute === "href" && entry.raw.includes("#"))) {
      const fragment = reference.raw.slice(reference.raw.indexOf("#") + 1);
      if (!fragment) continue;
      const resolution = localTarget(file, reference.raw, fileSet);
      if (!resolution?.found) continue;
      const targetHtml = fs.readFileSync(path.join(outputRoot, ...resolution.found.split("/")), "utf8");
      assert.match(targetHtml, new RegExp(`\\bid=["']${fragment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}["']`, "i"), `${file}: missing local fragment target ${reference.raw}`);
    }
  }
}

function configuratorBaselineVisualUrls() {
  const baseline = gitBlob("configuratori-3d-2d.html").toString("utf8");
  return new Set([...baseline.matchAll(/https:\/\/res\.cloudinary\.com\/[^\s"'()<>]+/gi)]
    .map((match) => match[0].replaceAll("&amp;", "&")));
}

const approvedLegacyCardAssetPaths = new Set([
  "v1777911837/Configuratore_e-commerce_x0cfvo.jpg",
  "v1777911838/Portale_commerciali_gu6ta3.jpg",
  "v1777911838/CPQ_lv1miq.jpg",
  "v1777911837/Planner_arredamento_eg9vpf.jpg",
  "v1777911838/arredamento_pdjefm.jpg",
  "v1777911837/macchinari_e_attrezzature_ujxyrm.jpg",
  "v1777911838/moda_e_acessori_cbiexl.jpg",
  "v1777911838/automotive_i0mcou.jpg",
  "v1777911837/serramenti_f2nxbu.jpg"
]);

// Task 29 reuses this existing production illustration only in the homepage
// capability card. Keep the nine hub assets and their completeness gate intact.
const reusedAiCapabilityUrl = "https://res.cloudinary.com/dqhbriryo/image/upload/f_auto,q_auto,w_1200,c_limit/v1752249260/Autodocs_AI_adhyrh.webp";
assert.ok(readGitBlobBuffer("513900768e8cce95a88132cfa1af93eb36e2ac3d", "index.html", root).buffer.includes(Buffer.from("v1752249260/Autodocs_AI_adhyrh.webp")), "Reused AI illustration must have production provenance");
const isReusedAiCapability = (route, url) => route.publicUrl === "/" && url === reusedAiCapabilityUrl;
assert.equal(isReusedAiCapability({ publicUrl: "/" }, reusedAiCapabilityUrl), true);
assert.equal(isReusedAiCapability({ publicUrl: "/automazioni-ai-business" }, reusedAiCapabilityUrl), false);
assert.equal(isReusedAiCapability({ publicUrl: "/" }, reusedAiCapabilityUrl + ".unexpected"), false);

function isApprovedLegacyCardVisualUrl(raw) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.hostname !== "res.cloudinary.com") return false;
    const prefix = "/dqhbriryo/image/upload/";
    if (!url.pathname.startsWith(prefix)) return false;
    const parts = url.pathname.slice(prefix.length).split("/");
    const versionIndex = parts.findIndex((part) => /^v\d+$/.test(part));
    if (versionIndex < 0) return false;
    return approvedLegacyCardAssetPaths.has(parts.slice(versionIndex).join("/"));
  } catch {
    return false;
  }
}

function resourceReferences(html, route) {
  const references = new Set();
  const deferredOriginalImages = new Set();
  const remoteReferences = new Set();
  const frozenVisualUrls = route.profile === "configurator" ? configuratorBaselineVisualUrls() : new Set();
  const exactRemoteScripts = new Set([
    "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js",
    "https://cdn.babylonjs.com/babylon.js",
    "https://cdn.babylonjs.com/loaders/babylon.glTF2FileLoader.js",
    "https://cdn.jsdelivr.net/npm/@google/model-viewer@3/dist/model-viewer.min.js"
  ]);

  const registerRemote = (raw) => {
    const normalized = raw.replaceAll("&amp;", "&");
    const isFrozenConfiguratorResource = route.profile === "configurator"
      && (exactRemoteScripts.has(normalized) || frozenVisualUrls.has(normalized));
    assert.ok(isFrozenConfiguratorResource || isApprovedLegacyCardVisualUrl(normalized) || isReusedAiCapability(route, normalized), `${route.publicUrl}: remote resource is outside the frozen or owner-approved visual allowlist: ${normalized}`);
    remoteReferences.add(normalized);
  };
  const networkTags = [
    ...tags(html, "script").map((tag) => ({ tag, attributes: ["src"] })),
    ...tags(html, "img").map((tag) => ({ tag, attributes: ["src", "srcset"] })),
    ...tags(html, "iframe").map((tag) => ({ tag, attributes: ["src"] })),
    ...tags(html, "source").map((tag) => ({ tag, attributes: ["src", "srcset"] })),
    ...tags(html, "video").map((tag) => ({ tag, attributes: ["src", "poster"] })),
    ...tags(html, "audio").map((tag) => ({ tag, attributes: ["src"] })),
    ...tags(html, "object").map((tag) => ({ tag, attributes: ["data"] })),
    ...tags(html, "embed").map((tag) => ({ tag, attributes: ["src"] })),
    ...tags(html, "model-viewer").map((tag) => ({ tag, attributes: ["src"] })),
    ...tags(html, "link")
      .filter((tag) => /\brel\s*=\s*["'][^"']*(?:stylesheet|icon|preload|modulepreload|manifest|apple-touch-icon)[^"']*["']/i.test(tag))
      .map((tag) => ({ tag, attributes: ["href"] }))
  ];

  for (const { tag, attributes } of networkTags) {
    for (const attributeName of attributes) {
      const value = attribute(tag, attributeName);
      if (!value) continue;
      const candidates = attributeName === "srcset"
        ? value.split(",").map((candidate) => candidate.trim().split(/\s+/, 1)[0])
        : [value];
      for (const raw of candidates) {
        if (!raw || raw.startsWith("data:")) continue;
        if (/^(?:https?:)?\/\//i.test(raw)) {
          registerRemote(raw);
          continue;
        }
        assert.doesNotMatch(raw, /^(?:javascript|vbscript):/i, `Generated page contains an executable resource URL: ${raw}`);
        const clean = raw.split(/[?#]/, 1)[0].replace(/^\//, "");
        if (clean) {
          references.add(clean);
          if (isDeferredOriginalImage(tag, clean) || isDeferredGallery44r2(tag, clean)
            || (mediaFiles50r1.includes(clean) && /\bloading="lazy"/.test(tag) && /\bdecoding="async"/.test(tag))) deferredOriginalImages.add(clean);
        }
      }
    }
  }
  for (const tagMatch of html.matchAll(/<[^>]+>/g)) {
    const style = attribute(tagMatch[0], "style");
    if (!style) continue;
    for (const urlMatch of style.matchAll(/url\(\s*["']?(https:\/\/res\.cloudinary\.com\/[^\s"')]+)["']?\s*\)/gi)) {
      registerRemote(urlMatch[1]);
    }
  }
  return { local: [...references], remote: [...remoteReferences], deferredOriginalImages: [...deferredOriginalImages] };
}

function compressedTransferSize(relativePath, bytes) {
  return /\.(?:html?|css|js|xml|txt|json)$/i.test(relativePath) ? zlib.gzipSync(bytes).length : bytes.length;
}

function assertPerformanceBudget(route, htmlBuffer) {
  if (route.profile !== "configurator") {
    const limit = htmlBudgets46[route.publicUrl] ?? htmlBudget;
    assert.ok(htmlBuffer.length <= limit, `${route.publicUrl}: HTML exceeds bounded route budget ${limit} (${htmlBuffer.length})`);
    assert.ok(zlib.gzipSync(htmlBuffer).length <= htmlGzipBudget46, `${route.publicUrl}: HTML exceeds 22 KiB gzip`);
  }
  const html = htmlBuffer.toString("utf8");
  const imageTags = tags(html, "img");
  for (const imageTag of imageTags) {
    assert.ok(attribute(imageTag, "width"), `${route.publicUrl}: image missing width`);
    assert.ok(attribute(imageTag, "height"), `${route.publicUrl}: image missing height`);
  }
  assert.ok((html.match(/\bfetchpriority=["']high["']/gi) ?? []).length <= 1, `${route.publicUrl}: more than one high-priority resource`);
  assert.equal((html.match(/<link\b[^>]*\brel=["']preload["']/gi) ?? []).length, 0, `${route.publicUrl}: unnecessary preload present`);

  const resources = resourceReferences(html, route);
  let initialTransfer = compressedTransferSize(route.destination, htmlBuffer);
  for (const resource of resources.local) {
    const resourcePath = path.join(outputRoot, ...resource.split("/"));
    assert.equal(fs.existsSync(resourcePath), true, `${route.publicUrl}: initial resource missing: ${resource}`);
    const bytes = fs.readFileSync(resourcePath);
    // Every local variant is still checked above. Lazy responsive alternatives
    // are not simultaneous initial transfers; the browser selects per slot.
    if (!resources.deferredOriginalImages.includes(resource)) initialTransfer += compressedTransferSize(resource, bytes);
  }
  if (route.profile !== "configurator") {
    assert.ok(initialTransfer <= initialTransferBudget, `${route.publicUrl}: initial transfer exceeds 700 KiB (${initialTransfer})`);
  }
  return {
    route: route.publicUrl,
    htmlBytes: htmlBuffer.length,
    initialTransferBytes: initialTransfer,
    deferredOriginalImageVariants: resources.deferredOriginalImages,
    initialTransferQualification: "STATIC_EAGER_RESOURCES_NOT_BROWSER_NETWORK_MEASUREMENT",
    remoteDocumentResources: resources.remote,
    standardBudgetApplicable: route.profile !== "configurator"
  };
}

function assertRouteRegistry() {
  assert.equal(BASE_COMMIT, TASK_BASE_COMMIT);
  assert.equal(BASE_COMMIT, "353a9cfa55dde08c8093e4455e821c08d88ab849");
  assert.deepEqual(UTILITY_CTA47_FROZEN_FILES, ["css/404.css", "richiesta-ricevuta.html"], "Only two frozen passthrough CTA files receive the exact T47-15 delta");
  assert.deepEqual(FROZEN_PASSTHROUGH_FILES, EXPECTED_FROZEN_PASSTHROUGH_FILES, "Eleventy frozen passthrough registry differs from the independent expected list");
  assert.deepEqual(OWNED_STATIC_FILES, EXPECTED_OWNED_STATIC_FILES, "Eleventy owned-static registry differs from the independent expected list");
  assert.deepEqual(GENERATED_ROUTES, EXPECTED_GENERATED_ROUTES, "Eleventy route registry differs from the independent page contract");
  assert.equal(EXPECTED_GENERATED_ROUTES.length, 10, "Exactly ten HTML routes must be generated");
  assert.equal(EXPECTED_FROZEN_PASSTHROUGH_FILES.length, 19, "42R1: eleven retired files excluded, bounded 404 edit owned separately");
  assert.equal(EXPECTED_OWNED_STATIC_FILES.length, 15 + publishedImageFiles43.length + 26 + 60 + 2 + 67 + 2 + 1 + 36, "Historical assets retained; WD48 gate/launcher, consent50 controller and 36 exact local media50R1 files");

  const allEntries = [
    ...EXPECTED_FROZEN_PASSTHROUGH_FILES.map((destination) => ({ destination })),
    ...EXPECTED_OWNED_STATIC_FILES.map((destination) => ({ destination })),
    ...EXPECTED_GENERATED_ROUTES
  ];
  assertUniqueDestinations(allEntries);

  for (const route of EXPECTED_GENERATED_ROUTES) {
    const sourcePath = path.join(root, ...route.source.split("/"));
    assert.equal(fs.existsSync(sourcePath), true, `Generated route source missing: ${route.source}`);
    const source = fs.readFileSync(sourcePath, "utf8");
    const permalink = firstMatch(source, /^permalink:\s*([^\r\n]+)$/m, `${route.source} permalink`).trim();
    assert.equal(permalink, route.destination, `${route.source}: permalink differs from registry`);
    assert.equal(route.canonical.includes(".html"), false, `${route.publicUrl}: canonical contains .html`);
    assert.ok(route.canonical.startsWith("https://solvex-ai3d.com"), `${route.publicUrl}: canonical is not production`);
    assert.ok(["legacy-direct", "gtm-verified"].includes(route.measurementMode ?? "legacy-direct"), `${route.publicUrl}: unknown page measurement profile`);
    const frontmatterMeasurement = source.match(/^measurementMode:\s*([^\r\n]+)$/m)?.[1]?.trim() ?? "legacy-direct";
    const frontmatterCsp = source.match(/^cspProfile:\s*([^\r\n]+)$/m)?.[1]?.trim() ?? "standard";
    assert.equal(frontmatterMeasurement, route.measurementMode ?? "legacy-direct", `${route.publicUrl}: frontmatter measurement profile mismatch`);
    assert.equal(frontmatterCsp, route.profile ?? "standard", `${route.publicUrl}: frontmatter CSP profile mismatch`);
  }

  assert.equal(fs.existsSync(path.join(root, "contattaci.html")), false, "Legacy contact passthrough source must be removed");
  assert.equal(fs.existsSync(path.join(root, "configuratori-3d-2d.html")), false, "Legacy configurator passthrough source must be removed");

  const actualPageSources = fs.readdirSync(path.join(root, "src"), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".njk"))
    .map((entry) => `src/${entry.name}`)
    .sort();
  assert.deepEqual(actualPageSources, EXPECTED_GENERATED_ROUTES.map((route) => route.source).sort(), "Routable Nunjucks source inventory differs from the independent registry");
}

function assertRuntimeAndPublishContract() {
  assert.equal(process.version, "v22.23.2", "Verification must run with exact Node 22.23.2");
  assert.match(process.env.npm_config_user_agent ?? "", /^npm\/10\.9\.8\b/, "Verification must run through exact npm 10.9.8");
  assert.equal(fs.readFileSync(path.join(root, ".nvmrc"), "utf8").trim(), "22.23.2", ".nvmrc must pin Node 22.23.2");

  const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const installedEleventy = JSON.parse(fs.readFileSync(path.join(root, "node_modules", "@11ty", "eleventy", "package.json"), "utf8"));
  assert.equal(packageJson.devDependencies?.["@11ty/eleventy"], "3.1.6", "package.json must pin Eleventy 3.1.6");
  assert.equal(installedEleventy.version, "3.1.6", "Installed Eleventy version must be 3.1.6");
  assert.equal(packageJson.scripts?.build, "node -e \"require('node:fs').rmSync('_site',{recursive:true,force:true})\" && eleventy", "Canonical build command changed");

  const netlify = fs.readFileSync(path.join(root, "netlify.toml"), "utf8");
  assert.match(netlify, /^\s*command\s*=\s*["']npm run build["']\s*$/m, "Netlify build command must be npm run build");
  assert.match(netlify, /^\s*publish\s*=\s*["']_site["']\s*$/m, "Netlify publish directory must be _site");
  const verifyTarget = process.env.SOLVEX_VERIFY_TARGET ?? "candidate";
  assert.ok(["candidate", "staging"].includes(verifyTarget), `Unknown SOLVEX_VERIFY_TARGET: ${verifyTarget}`);
  if (verifyTarget === "candidate") {
    assert.doesNotMatch(beforeWd46("netlify.toml", netlify), /X-Robots-Tag|noindex/i, "Candidate must not contain global staging noindex; the independently verified demo-only noindex is deliberate");
  } else {
    assert.equal((netlify.match(/X-Robots-Tag\s*=\s*["']noindex, nofollow, noarchive, nosnippet["']/g) ?? []).length, 1, "Staging must contain the exact global noindex policy once");
    assert.match(netlify, /\[\[headers\]\][\s\S]*?for\s*=\s*["']\/\*["'][\s\S]*?\[headers\.values\]/, "Staging noindex policy must apply globally");
  }
}

assert.throws(() => assertMeasurementMode(undefined), /Unknown or missing measurement mode/);
assert.throws(() => assertMeasurementMode({ mode: "unknown" }), /Unknown or missing measurement mode/);
assert.throws(() => assertUniqueDestinations([{ destination: "A.html" }, { destination: "a.HTML" }]), /Duplicate output route/);
assertRuntimeAndPublishContract();
assertRouteRegistry();

const measurement = JSON.parse(fs.readFileSync(path.join(root, "src", "_data", "measurement.json"), "utf8"));
assertMeasurementMode(measurement);
assert.deepEqual(measurement, {
  mode: "legacy-direct",
  gtmId: "GTM-MBBDZZFT",
  ga4Id: "G-VW0JHKW0ZW",
  adsId: "AW-17512988470"
}, "Measurement identifiers or default mode changed");

const siteShellSource = fs.readFileSync(path.join(root, "js", "site-shell.js"), "utf8");
const helperFile = "js/netlify-lead-form.js";
const helperBefore = readGitBlobBuffer("ffa0b3cab1d444420bc460a4307fe1593ebbf692", helperFile, root).buffer;
const helperAfter = fs.readFileSync(path.join(root, helperFile));
const originalSources = "['contattaci_page', 'configuratori_3d']";
const expandedSources = "['contattaci_page', 'configuratori_3d', 'ecommerce_page', 'cpq_portali_page', 'planner_arredamento_page', 'automazioni_ai_page']";
const normalizedHelperAfter = helperAfter.toString("utf8").replace(/\r\n/g, "\n");
assert.equal(normalizedHelperAfter.split(expandedSources).length - 1, 1, "Exactly one expanded allowlist required");
assert.equal(normalizedHelperAfter.replace(expandedSources, originalSources), helperBefore.toString("utf8").replace(/\r\n/g, "\n"), "The helper delta must consist ONLY of four explicit source additions");
const sourceAllowlistEvidence = {
  result: "EXACT_FOUR_ADDITIONS", baseCommit: "ffa0b3cab1d444420bc460a4307fe1593ebbf692",
  beforeGitSha256: sha256(helperBefore), afterSourceSha256: sha256(helperAfter),
  normalizedAfterSha256: sha256(Buffer.from(normalizedHelperAfter)), eolNormalization: "CRLF_TO_LF_FOR_DELTA_ONLY"
};
const serviceAdapterSource = fs.readFileSync(path.join(root, "js/service-demo-form.js"), "utf8");
assert.doesNotMatch(serviceAdapterSource, /fetch\s*\(|XMLHttpRequest|sendBeacon|randomUUID|dataLayer|sessionStorage|localStorage|setInterval|setTimeout|lead_id/, "Adapter must not duplicate transport, UUID, consent, dedup or retry engines");
assert.match(serviceAdapterSource, /helper\.bind\(/);
assert.doesNotMatch(serviceAdapterSource, /noValidate\s*=|novalidate/i, "Only the helper may disable native validation after initialization");
run(process.execPath, ["--check", path.join(root, "js", "site-shell.js")]);
run(process.execPath, ["--check", path.join(root, "tests", "no-js-smoke-server.mjs")]);
assert.doesNotMatch(siteShellSource, /\bfetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|\.submit\s*\(|requestSubmit|createElement\s*\(\s*["']script["']|https?:\/\//i, "site-shell.js must remain UI-only with no network, form submission, or dynamic remote script behavior");
assert.doesNotMatch(siteShellSource, /setInterval|autoplay|cloneNode/i, "site-shell.js must not add autoplay or infinite-loop behavior");
for (const marker of ["Escape", "event.key !== \"Tab\"", "summary.focus({ preventScroll: true })", "is-menu-open", "setBackgroundInert", "openingScrollY", "prefers-reduced-motion: reduce", "ArrowLeft", "ArrowRight", "Home", "End", "reachableLeft", "goPrevious", "goNext"]) {
  assert.ok(siteShellSource.includes(marker), `site-shell.js interaction contract missing: ${marker}`);
}
const foundationCssSource = fs.readFileSync(path.join(root, "css", "foundation.css"), "utf8");
assert.match(foundationCssSource, /\.button\.button--quote\s*\{[^}]*border:\s*1px solid transparent/s, "Task47 quote actions have one CSS pixel and the approved gradient border");
assert.match(foundationCssSource, /\.button\.button--explore\s*\{[^}]*border:\s*1px solid var\(--sx-pink\)/s, "Task47 exploration actions have one CSS pixel and a magenta outline");
assert.match(foundationCssSource, /--sx-bg:\s*light-dark\(#f5f5f7, #000000\)/, "Production light/dark backgrounds required");
assert.match(foundationCssSource, /--sx-gradient:\s*linear-gradient\(90deg, #45b6fe, #d95bc5\)/, "Canonical two-stop production brand gradient required");
assert.match(foundationCssSource, /scrollbar-gutter:\s*stable/, "Scrollbar space must remain stable for the persistent control");
assert.doesNotMatch(foundationCssSource, /\.(?:eyebrow|section-kicker)::before/, "Global eyebrow/kicker gradient bars must stay removed");
const shellCssSource = fs.readFileSync(path.join(root, "css", "site-shell.css"), "utf8");
assert.match(shellCssSource, /html\.is-menu-open\s*\{\s*overflow:\s*hidden;/, "Menu locks only the document scroll container");
assert.doesNotMatch(shellCssSource, /body\.is-menu-open[^}]*overflow:\s*hidden/s, "Body scroll containment must not displace the sticky menu trigger after a long scroll");
assert.ok(siteShellSource.includes("first.focus({ preventScroll: true })"), "Focus-loop return must not scroll the document under the menu");
assert.match(shellCssSource, /\.site-navigation__overlay\s*\{[^}]*position:\s*fixed[^}]*inset:\s*0/s, "Menu overlay must fill the viewport");
assert.match(shellCssSource, /\.site-navigation__trigger\s*\{[^}]*position:\s*relative[^}]*z-index:\s*12/s, "Persistent summary must stay above the fixed overlay");
assert.doesNotMatch(shellCssSource, /site-navigation__close|visibility:\s*hidden;\s*pointer-events:\s*none/, "Do not replace or hide the persistent control");
assert.doesNotMatch(shellCssSource, /\.site-header::before/, "Global header gradient bar must stay removed");
assert.match(shellCssSource, /transition:[^;]*300ms/s, "Menu transition must remain within the approved 250-350 ms range");
const railCssSource = fs.readFileSync(path.join(root, "css", "marketing-pages.css"), "utf8");
assert.match(railCssSource, /\.visual-card-rail__track\s*\{[^}]*overflow-x:\s*auto[^}]*scroll-snap-type:\s*x mandatory/s, "Visual rail must use native horizontal scroll snap");

assert.doesNotMatch(railCssSource, /radial-gradient|visual-card__visual|justify-content:\s*flex-end|margin-right:\s*calc/, "Retired mockups, bottom-copy and one-sided rail breakout must not return");
assert.match(railCssSource, /\.visual-card__inner\s*\{[^}]*justify-content:\s*flex-start/s, "Card copy must start at the top");
assert.match(railCssSource, /\.faq-symbol\s*\{[^}]*border-radius:\s*50%/s, "FAQ toggle must retain the circular production treatment");
const socialSource = fs.readFileSync(path.join(root, "src/_includes/partials/social-icon.njk"), "utf8");
assert.match(socialSource, /Font Awesome Free 6\.5\.2.*CC BY 4\.0/, "Official social glyph attribution must be preserved");
assert.doesNotMatch(socialSource, /<rect\b|<circle\b|M5 4l14 16/, "Do not restore approximated social brands");
for (const source of [foundationCssSource, shellCssSource, railCssSource]) {
  assert.doesNotMatch(source, /#070911|#0f1420|#151b29|#168bf2|radial-gradient/i, "Superseded blue-black theme must not return");
}

assert.doesNotMatch(shellCssSource, /\.site-footer__social a\s*\{[^}]*border(?:-radius)?\s*:/s, "Social glyphs must not receive decorative circular badges");
const configuratorCssSource = fs.readFileSync(path.join(root, "css/configuratori-3d-2d.css"), "utf8");
assert.match(configuratorCssSource, /\.qr-modal\s*\{[^}]*position:\s*fixed[^}]*z-index:\s*1700/s, "The QR modal must escape the clipped viewer and preserve its overlay stacking");
for (const selector of [".qr-modal__dialog", ".qr-close", "#qr-code"]) {
  assert.ok(configuratorCssSource.includes(selector), `Frozen QR styling hook missing: ${selector}`);
}

const expectedOutputs = [
  ...EXPECTED_FROZEN_PASSTHROUGH_FILES,
  ...EXPECTED_OWNED_STATIC_FILES,
  ...EXPECTED_GENERATED_ROUTES.map((route) => route.destination)
];
assert.equal(expectedOutputs.length, EXPECTED_FROZEN_PASSTHROUGH_FILES.length + EXPECTED_OWNED_STATIC_FILES.length + EXPECTED_GENERATED_ROUTES.length, "Inventory derived from the independent registries");

const frozenEvidence = [];
const ownedEvidence = [];
const performanceEvidence = [];

function verifyBuiltOutput() {
  const utilityCta47OutputEvidence = assertUtilityCta47Output(root, outputRoot);
  assertMobileHoverOutput47R1(root, outputRoot);
  assertInputOutput47R2(root, outputRoot);
  assertEditorialMotionOutput47R3(root, outputRoot);
  const builtInventory = inventory();
  const inventoryComparison = compareInventories(expectedOutputs, builtInventory.rows.map((row) => row.path));
  assert.deepEqual(inventoryComparison.missing, [], "Published output has missing paths");
  assert.deepEqual(inventoryComparison.extra, [], "Published output has extra paths");
  assert.deepEqual(inventoryComparison.duplicates, [], "Published output has duplicate paths");

  const titles = new Set();
  const descriptions = new Set();
  const canonicals = new Set();
  const currentPerformance = [];
  for (const route of EXPECTED_GENERATED_ROUTES) {
    const htmlPath = path.join(outputRoot, ...route.destination.split("/"));
    const htmlBuffer = fs.readFileSync(htmlPath);
    const html = htmlBuffer.toString("utf8");
    assertGeneratedPageContract(route, html);
    const key46 = ({"/":"home","/chi-siamo":"about","/configuratori-3d-2d":"configurators","/configuratori-ecommerce":"ecommerce","/software-cpq-portali-commerciali":"cpq","/planner-configuratori-arredamento":"planner","/automazioni-ai-business":"automation","/contattaci":"contact"})[route.publicUrl];
    if (key46) assertUi46Html(key46, html);
    assertOriginalHtml(route, html);
    assertVisual32Html(route.publicUrl, html);
    if (route.publicUrl === '/') assertGalleryHtml44r2(html);
    assertPolish33Html(route.publicUrl, html);
    assertLaunch36Html(route.publicUrl, html);
    assertQuote38Html(route.publicUrl, html);
    currentPerformance.push(assertPerformanceBudget(route, htmlBuffer));

    const title = stripMarkup(firstMatch(html, /<title>([\s\S]*?)<\/title>/i, `${route.publicUrl} title`));
    const description = metaContent(html, "name", "description");
    const canonical = linkHref(html, "canonical");
    assert.equal(titles.has(title), false, `${route.publicUrl}: duplicate title`);
    assert.equal(descriptions.has(description), false, `${route.publicUrl}: duplicate description`);
    assert.equal(canonicals.has(canonical), false, `${route.publicUrl}: duplicate canonical`);
    titles.add(title);
    descriptions.add(description);
    canonicals.add(canonical);
  }

  const missing = missingLinks(expectedOutputs);
  assert.deepEqual(missing, [], "No local-link defects remain in the published artifact");
  const outputFiles = new Map(builtInventory.rows.map(row => [row.path, fs.readFileSync(path.join(outputRoot,row.path))]));
  assertRetirement42Output(outputFiles);
  assertCleanOutput43(outputFiles);
  assertWd46Output(root, outputRoot);
  assertLocalFragments(expectedOutputs);

  const sitemap = fs.readFileSync(path.join(outputRoot, "sitemap.xml"), "utf8");
  const sitemapUrls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.deepEqual(sitemapUrls, exactSitemapUrls, "Sitemap URL set or order changed");
  assert.equal(new Set(sitemapUrls).size, sitemapUrls.length, "Sitemap contains duplicate URLs");
  assert.doesNotMatch(sitemap, /staging|\.html<\/loc>|richiesta-ricevuta|404|\/src|\/tests/i, "Sitemap contains a forbidden URL");

  for (const file of expectedOutputs) {
    const segments = file.toLowerCase().split("/");
    assert.equal(segments.some((segment) => new Set(["src", "tests", "node_modules", ".git", "reports", "report", "_site"]).has(segment)), false, `Forbidden publish path: ${file}`);
    assert.equal(["package.json", "package-lock.json", "netlify.toml", ".nvmrc", "eleventy.config.js"].includes(file.toLowerCase()), false, `Forbidden publish file: ${file}`);
  }

  const contact = fs.readFileSync(path.join(outputRoot, "contattaci.html"), "utf8");
  const configurator = fs.readFileSync(path.join(outputRoot, "configuratori-3d-2d.html"), "utf8");
  assert.equal((contact.match(/name=["']contact-main["']/g) ?? []).length, 1, "contact-main form missing or duplicated");
  assert.equal((configurator.match(/name=["']mini-demo-configuratori["']/g) ?? []).length, 1, "mini-demo-configuratori form missing or duplicated");
  assertContactFormContract(contact);
  assertConfiguratorFunctionalContract(configurator);
  for (const contract of serviceDemoContracts) {
    assertServiceDemoContract(fs.readFileSync(path.join(outputRoot, contract[0] + ".html"), "utf8"), contract);
  }

  const netlifyForms = expectedOutputs
    .filter((file) => file.endsWith(".html"))
    .flatMap((file) => {
      const html = fs.readFileSync(path.join(outputRoot, ...file.split("/")), "utf8");
      return [...html.matchAll(/<form\b[^>]*\bdata-netlify=["']true["'][^>]*>/gi)].map((match) => ({ file, tag: match[0] }));
    });
  assert.equal(netlifyForms.length, 6, "Published output must expose exactly the six deliberate Netlify forms");
  assert.deepEqual(netlifyForms.map((entry) => attribute(entry.tag, "name")).sort(), ["contact-main", "demo-automazioni-ai", "demo-configuratori-ecommerce", "demo-cpq-portali", "demo-planner-arredamento", "mini-demo-configuratori"], "Netlify form identities changed");

  return { builtInventory, inventoryComparison, currentPerformance, utilityCta47OutputEvidence };
}

// T47-15 validates current utility CTA bytes before narrowing only the obsolete
// Git-identity comparison. RAW source-to-output copying remains mandatory.
const utilityCta47Evidence = assertUtilityCta47Sources(root);
const unchangedFrozenFiles47 = EXPECTED_FROZEN_PASSTHROUGH_FILES.filter(file => !UTILITY_CTA47_FROZEN_FILES.includes(file));
assert.equal(unchangedFrozenFiles47.length, 17, "All other frozen passthrough files retain their original identity gate");
run("git", ["-c", `safe.directory=${root}`, "diff", "--quiet", "--no-ext-diff", BASE_COMMIT, "--", ...unchangedFrozenFiles47]);

buildFromAbsentOutput();

for (const file of EXPECTED_FROZEN_PASSTHROUGH_FILES) {
  const source = fs.readFileSync(path.join(root, ...file.split("/")));
  const output = fs.readFileSync(path.join(outputRoot, ...file.split("/")));
  const baseline = readGitBlobBuffer(BASE_COMMIT, file, root);
  const sourceObjectId = cleanFilteredObjectId(file, file);
  const outputObjectId = cleanFilteredObjectId(file, path.join("_site", ...file.split("/")));
  const rawCopy = compareRawBuffers(source, output, `Frozen passthrough ${file}`);
  if (UTILITY_CTA47_FROZEN_FILES.includes(file)) {
    assert.equal(beforeUtilityCta47(file, source), baseline.buffer.toString("utf8").replace(/\r\n/g, "\n"), `Frozen ${file}: only exact T47-15 CTA literals may differ from the original base`);
    assert.equal(outputObjectId, sourceObjectId, `T47-15 filtered source/output identity differs: ${file}`);
  } else {
    assert.equal(sourceObjectId, baseline.objectId, `Frozen source differs from Git base: ${file}`);
    assert.equal(outputObjectId, baseline.objectId, `Frozen output differs from Git base: ${file}`);
  }
  frozenEvidence.push({
    file,
    baseObjectId: baseline.objectId,
    sourceObjectId,
    outputObjectId,
    sourceSha256: sha256(source),
    outputSha256: sha256(output),
    result: rawCopy.result,
    authorizedDelta: UTILITY_CTA47_FROZEN_FILES.includes(file) ? "EXACT_T47_15_CTA_LITERALS" : "NONE"
  });
}

for (const file of EXPECTED_OWNED_STATIC_FILES) {
  const source = fs.readFileSync(path.join(root, ...file.split("/")));
  const output = fs.readFileSync(path.join(outputRoot, ...file.split("/")));
  const comparison = compareRawBuffers(source, output, `Owned static ${file}`);
  ownedEvidence.push({ file, bytes: source.length, sha256: sha256(source), result: comparison.result });
}

const originalImageEvidence = assertOriginalSources(root);
const cleanImage43Evidence = assertCleanSources43(root);
const visual32SourceEvidence = assertVisual32Sources(root);
const polish33SourceEvidence = assertPolish33Sources(root);
const launch36Evidence = assertLaunch36Sources(root);
const quote38Evidence = assertQuote38Sources(root);
const nonvisual40Evidence = assertNonvisual40Sources(root);
const nonvisual41Evidence = assertNonvisual41Sources(root);
const retirement42Evidence = assertRetirement42Sources(root);
const wd46Evidence = assertWd46Sources(root);
const detail46Evidence = assertDetailInventory46();
for (const route of GENERATED_ROUTES) assertNonvisual40Html(route.publicUrl, fs.readFileSync(path.join(outputRoot,route.destination),'utf8'));
const browserVisual32Evidence = process.env.SOLVEX_VISUAL_32_EVIDENCE
  ? assertVisualEvidence32(root, process.env.SOLVEX_VISUAL_32_EVIDENCE)
  : { result: "NOT_RUN_SEPARATE_REAL_BROWSER_GATE", requiredBeforeStaging: true };
const firstVerification = verifyBuiltOutput();
const localMedia50R1Evidence = assertMediaOutput50R1(root);

buildFromAbsentOutput();
const secondVerification = verifyBuiltOutput();
assertMediaOutput50R1(root);
assert.deepEqual(secondVerification.builtInventory, firstVerification.builtInventory, "Two clean consecutive builds are not byte-for-byte reproducible");
performanceEvidence.push(...secondVerification.currentPerformance);

const binaryPostBuildEvidence = verifyRealBinaryOutputs({ root, outputRoot, baseRef: BASE_COMMIT });

const displayOnly32Evidence = assertDisplayOnly32(root, outputRoot);
const functionalFreezeEvidence = functionalProtectedFiles.map((file) => {
  if (file === "js/contattaci.js") {
    const source = fs.readFileSync(path.join(root,file),'utf8');
    assert.equal(beforeNonvisual40(file,source),gitBlob(file).toString('utf8').replace(/\r\n/g,'\n'),'Contact engine unchanged except exact40 privacy error and exact41 focus');
    return {file,result:'PASS_EXACT_40_PRIVACY_AND_41_FOCUS_ONLY',sourceSha256:sha256(Buffer.from(source))};
  }
  const frozen = frozenEvidence.find((entry) => entry.file === file);
  assert.ok(frozen, `Functionally protected file is not frozen passthrough: ${file}`);
  const baseObjectId = gitBlobObjectId(file);
  assert.equal(frozen.sourceObjectId, baseObjectId, `Protected source identity changed: ${file}`);
  assert.equal(frozen.outputObjectId, baseObjectId, `Protected output identity changed: ${file}`);
  return { file, baseObjectId, sourceSha256: frozen.sourceSha256, outputSha256: frozen.outputSha256, result: "PASS" };
});

const legacyReferenceEvidence = legacyReferenceFiles.map((file) => {
  const preserved = retirement42Evidence.sources.find(entry => entry.file === file);
  assert.ok(preserved, `Retired source is not protected by the Git preservation gate: ${file}`);
  assert.equal(fs.existsSync(path.join(outputRoot,file)),false,`Retired source published: ${file}`);
  return { ...preserved, result: "PASS_SOURCE_PRESERVED_OUTPUT_EXCLUDED" };
});
assert.equal(fs.existsSync(path.join(root, "placeholder-landing-page.html")), false, "Missing legacy placeholder must not be synthesized in source");
assert.equal(fs.existsSync(path.join(outputRoot, "placeholder-landing-page.html")), false, "Missing legacy placeholder must not be synthesized in output");

const sharedCssFiles = [
  "css/foundation.css",
  "css/site-shell.css",
  "css/marketing-pages.css",
  "css/cookie-banner.css"
];
const sharedCssGzipBytes = sharedCssFiles.reduce((total, file) => {
  const css = fs.readFileSync(path.join(root, ...file.split("/")));
  assert.doesNotMatch(css.toString("utf8"), /@import\s+url\s*\(\s*["']?(?:https?:)?\/\/|url\s*\(\s*["']?(?:https?:)?\/\//i, `${file}: remote CSS resource forbidden`);
  return total + zlib.gzipSync(css).length;
}, 0);
const shellJsGzipBytes = zlib.gzipSync(fs.readFileSync(path.join(root, "js", "site-shell.js"))).length;
assert.ok(sharedCssGzipBytes <= sharedCssGzipBudget, `Shared CSS exceeds 14 KiB gzip (${sharedCssGzipBytes})`);
assert.ok(shellJsGzipBytes <= shellJsGzipBudget, `Shell JS exceeds 5 KiB gzip (${shellJsGzipBytes})`);

const frozenManifestSha256 = sha256(Buffer.from(frozenEvidence
  .map((entry) => `${entry.file}\0${entry.baseObjectId}`)
  .sort()
  .join("\n"), "utf8"));

const summary = {
  result: "PASS",
  node: process.version,
  npm: (process.env.npm_config_user_agent ?? "").split(" ")[0],
  verifyTarget: process.env.SOLVEX_VERIFY_TARGET ?? "candidate",
  baseCommit: BASE_COMMIT,
  outputCount: secondVerification.builtInventory.rows.length,
  frozenPassthroughCount: EXPECTED_FROZEN_PASSTHROUGH_FILES.length,
  ownedStaticCount: EXPECTED_OWNED_STATIC_FILES.length,
  generatedRouteCount: EXPECTED_GENERATED_ROUTES.length,
  aggregateSha256: secondVerification.builtInventory.aggregate,
  twoBuildReproducibility: "PASS",
  publishBoundary: "PASS",
  localLinks: "PASS_NO_MISSING_LINKS",
  seoAndSchema: "PASS",
  contentContract: "PASS",
  measurementMode: measurement.mode,
  measurementProfiles: { legacyDirectRoutes: 4, gtmVerifiedRoutes: 6 },
  cspProfiles: { standardRoutes: 8, leadRoutes: 1, configuratorRoutes: 1 },
  menuContract: "PASS",
  railContract: "PASS",
  institutionalVoiceLint: "PASS",
  contactFormContract: "PASS",
  generatedPagesGoogleConnectionHints: 0,
  generatedPagesChatbotRuntime: 0,
  legalContentFreeze: "PASS",
  cspHardening: "PASS",
  configuratorFunctionalFreeze: "PASS_WITH_EXACT_32_DISPLAY_40_PRIVACY_41_FOCUS_AND_50R1_MEDIA_URL_DELTAS",
  localMedia50R1: localMedia50R1Evidence,
  contactFunctionalFreeze: "PASS",
  formsDetected: 6,
  sourceAllowlistEvidence,
  serviceDemoFormsBuild: "PASS",
  serviceDemoProviderDelivery: "NOT_TESTED_NO_REAL_SUBMISSION",
  frozenManifestSha256,
  sharedCssGzipBytes,
  shellJsGzipBytes,
  performanceEvidence,
  binarySafeVerifier: "PASS",
  binaryPostBuildEvidence,
  functionalFreezeEvidence,
  legacyReferenceEvidence,
  ownedEvidence,
  originalImageEvidence,
  cleanImage43Evidence,
  visual32SourceEvidence,
  polish33SourceEvidence,
  launch36Evidence,
  quote38Evidence,
  nonvisual40Evidence,
  nonvisual41Evidence,
  retirement42Evidence,
  utilityCta47Evidence,
  utilityCta47OutputEvidence: [firstVerification.utilityCta47OutputEvidence, secondVerification.utilityCta47OutputEvidence],
  wd46Evidence,
  detail46Evidence,
  browserVisual32Evidence,
  displayOnly32Evidence,
  inventory: secondVerification.inventoryComparison
};

console.log(`VERIFY_SUMMARY=${JSON.stringify(summary)}`);
