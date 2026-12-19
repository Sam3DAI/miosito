// frontend/js/modelCatalogLoader.js
(function () {
  async function fetchJson(url) {
    await window.WD48Availability.wait();
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) {
      throw new Error(`Impossibile caricare JSON: ${url}`);
    }
    return res.json();
  }

  function mergeMapLibrary(target, source, kind, modelId) {
    Object.entries(source || {}).forEach(([mapId, def]) => {
      if (target[mapId]) {
        throw new Error(
          `Duplicato ${kind} map id "${mapId}" nel modello "${modelId}".`
        );
      }
      target[mapId] = def;
    });
  }

  function normalizeModelManifest(manifest, fallbackId) {
  if (!manifest || typeof manifest !== "object") {
    throw new Error(`Manifest modello non valido: ${fallbackId || "(senza id)"}`);
  }

  const id = manifest.id || fallbackId;
  if (!id) {
    throw new Error("Manifest modello senza id");
  }

  return {
    id,
    name: manifest.name || id.toUpperCase(),
    notes: manifest.notes || "",
    glb: manifest.glb || "",
    meshSlots: manifest.meshSlots || {},
    finishSlots: manifest.finishSlots || {},
    ui: manifest.ui || {},

    materialProfiles: manifest.materialProfiles || {
      default: {},
      bySlot: {}
    },
    normalMapLibrary: manifest.normalMapLibrary || {},
    roughnessMapLibrary: manifest.roughnessMapLibrary || {}
  };
}

  async function loadModelCatalog(baseUrl) {
    const base = await fetchJson(baseUrl);

    const modelManifestEntries = Array.isArray(base.modelManifests)
      ? base.modelManifests
      : [];

    const mergedNormalMapLibrary = {
      ...(base.normalMapLibrary || {})
    };

    const mergedRoughnessMapLibrary = {
      ...(base.roughnessMapLibrary || {})
    };

    const models = [];

    const manifests = await Promise.all(modelManifestEntries.map(async entry => {
      if (!entry?.file) {
        throw new Error(`Manifest senza file per modello ${entry?.id || "(sconosciuto)"}`);
      }

      const manifest = await fetchJson(entry.file);
      return normalizeModelManifest(manifest, entry.id);
    }));
    for (const normalized of manifests) {

      mergeMapLibrary(
        mergedNormalMapLibrary,
        normalized.normalMapLibrary,
        "normal",
        normalized.id
      );

      mergeMapLibrary(
        mergedRoughnessMapLibrary,
        normalized.roughnessMapLibrary,
        "roughness",
        normalized.id
      );

      models.push(normalized);
    }

    return {
      palettes: base.palettes || {},
      finishCatalog: base.finishCatalog || {},
      normalMapLibrary: mergedNormalMapLibrary,
      roughnessMapLibrary: mergedRoughnessMapLibrary,
      models
    };
  }

  window.WDModelCatalogLoader = {
    loadModelCatalog
  };
})();
