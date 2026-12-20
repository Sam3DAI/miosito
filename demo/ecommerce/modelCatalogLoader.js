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
    // Resolve once for the lifetime of the scene. The preloader, material
    // resolver and all aliases then share the same texture cache keys.
    const compact = typeof window.matchMedia === "function" &&
      window.matchMedia("(max-width: 680px), (pointer: coarse) and (max-width: 1024px)").matches;
    const compactMaps = compact && new Map([
      ["./assets/maps/4ccc67a1574c9fc16b42b3e7273b3c718e90cc1d9c56d0f1190b7e718d0aa16c.jpg",
       "./assets/maps/b5d4dc59926ea0b81d5ccd6a6214459554d65c6fe9cb5861379e5f49cf80c16e.jpg"],
      ["./assets/maps/91bf50816e3fed6d0bf4483fc3adde2bcbc5d8a336d7559000178f412bd928df.jpg",
       "./assets/maps/a163b366d864af2b5650ec1235a1c8e6b141a593902e9fbaf00396a5eb458d5d.jpg"],
      ["./assets/maps/d81f82322e1b01ed098e24a79abcac5cbe6932978dd205cd6ad9278097fd58fa.jpg",
       "./assets/maps/f00bfbb87ae7bf3db82ba83ffb48fa52c7f410e45bb9bde6a80fd676c20a41ca.jpg"],
      ["./assets/maps/c3c8e2d5f3cf624dc2877d4748c5559b48b23a441bf52c4fbfe44c5ded8e49fa.jpg",
       "./assets/maps/c4c9d3897506938f52aaa667682cbcdb13b48705325d6487c4b004d4ff588e06.jpg"]
    ]);
    for (const normalized of manifests) {
      if (compactMaps) {
        for (const library of [normalized.normalMapLibrary, normalized.roughnessMapLibrary]) {
          for (const entry of Object.values(library)) {
            const file = compactMaps.get(entry.file);
            if (file) entry.file = file;
          }
        }
      }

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
