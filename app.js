/* Change Map — NASA GIBS daily imagery with a date slider and a swipe compare.
   Labels and coastlines come from OpenFreeMap vector tiles (OpenStreetMap data).
   The view is kept in the URL hash, so a link shows the same place and date. */

(function () {
  "use strict";

  var GIBS = "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best";
  var VECTOR = "https://tiles.openfreemap.org/planet";
  var GLYPHS = "https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf";
  var START = { center: [-122.33, 47.61], zoom: 10 };
  var MAX_BACK = 58;   // oldest date the slider offers, in days
  var MIN_BACK = 2;    // newest date the slider offers: GIBS needs a day or two
  var COMPARE_DAYS = 28;

  var LAYERS = {
    s30: {
      id: "HLS_S30_Nadir_BRDF_Adjusted_Reflectance",
      ext: "png",
      level: 12,
      maxzoom: 12,
      name: "Sentinel-2 (HLS) · 30 m"
    },
    l30: {
      id: "HLS_L30_Nadir_BRDF_Adjusted_Reflectance",
      ext: "png",
      level: 12,
      maxzoom: 12,
      name: "Landsat (HLS) · 30 m"
    },
    modis: {
      id: "MODIS_Terra_CorrectedReflectance_TrueColor",
      ext: "jpg",
      level: 9,
      maxzoom: 9,
      name: "MODIS Terra · 250 m"
    }
  };

  var state = {
    offset: MIN_BACK,
    compare: false,
    layer: "s30",
    split: 0.5,
    probeSeq: 0,
    note: ""
  };

  var stage = document.getElementById("stage");
  var handle = document.getElementById("handle");
  var chipA = document.getElementById("chipA");
  var chipB = document.getElementById("chipB");
  var loading = document.getElementById("loading");
  var statusEl = document.getElementById("status");
  var dateOut = document.getElementById("dateOut");
  var slider = document.getElementById("date");
  var compareBox = document.getElementById("compare");
  var layerSelect = document.getElementById("layer");
  var resetBtn = document.getElementById("reset");

  /* ---------- dates ---------- */

  function isoDaysAgo(days) {
    var d = new Date();
    d.setUTCHours(12, 0, 0, 0);
    d.setUTCDate(d.getUTCDate() - days);
    return d.toISOString().slice(0, 10);
  }

  function daysAgoOf(dateStr) {
    var p = dateStr.split("-");
    var then = Date.UTC(+p[0], +p[1] - 1, +p[2], 12, 0, 0, 0);
    var now = Date.now();
    return Math.round((now - then) / 86400000);
  }

  function fmt(dateStr) {
    var p = dateStr.split("-");
    var d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    return d.toLocaleDateString(undefined, {
      day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
    });
  }

  function currentDate() { return isoDaysAgo(state.offset); }
  function compareDate() { return isoDaysAgo(state.offset + COMPARE_DAYS); }

  /* ---------- tile URLs ---------- */

  function cfg() { return LAYERS[state.layer]; }

  function template(date) {
    var c = cfg();
    return GIBS + "/" + c.id + "/default/" + date +
      "/GoogleMapsCompatible_Level" + c.level + "/{z}/{y}/{x}." + c.ext;
  }

  function tileUrl(date, z, x, y) {
    var c = cfg();
    return GIBS + "/" + c.id + "/default/" + date +
      "/GoogleMapsCompatible_Level" + c.level + "/" + z + "/" + y + "/" + x + "." + c.ext;
  }

  /* ---------- style with imagery, coastlines and names ---------- */

  /* English name first, then the local name. */
  var NAME = ["coalesce", ["get", "name:en"], ["get", "name"]];

  function overlayLayers() {
    return [
      /* Coastlines: the edge of every water polygon, drawn as a thin line. */
      {
        id: "coastline",
        type: "line",
        source: "vec",
        "source-layer": "water",
        paint: {
          "line-color": "rgba(255,255,255,.55)",
          "line-width": ["interpolate", ["linear"], ["zoom"], 2, 0.4, 8, 0.8, 14, 1.4]
        }
      },
      /* Country borders. */
      {
        id: "border",
        type: "line",
        source: "vec",
        "source-layer": "boundary",
        filter: ["==", ["get", "admin_level"], 2],
        paint: {
          "line-color": "rgba(255,255,255,.5)",
          "line-width": ["interpolate", ["linear"], ["zoom"], 2, 0.5, 8, 0.9],
          "line-dasharray": [2, 2]
        }
      },
      /* Ocean and sea names. */
      {
        id: "name-water",
        type: "symbol",
        source: "vec",
        "source-layer": "water_name",
        minzoom: 2,
        maxzoom: 12,
        filter: ["in", ["get", "class"], ["literal", ["ocean", "sea"]]],
        layout: {
          "text-field": NAME,
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 2, 10, 6, 13, 10, 15],
          "text-letter-spacing": 0.25,
          "text-transform": "uppercase",
          "text-max-width": 8,
          "text-padding": 4
        },
        paint: {
          "text-color": "#bfe4ff",
          "text-halo-color": "rgba(4,10,18,.85)",
          "text-halo-width": 1.4
        }
      },
      /* Country names. */
      {
        id: "name-country",
        type: "symbol",
        source: "vec",
        "source-layer": "place",
        minzoom: 0,
        maxzoom: 8,
        filter: ["in", ["get", "class"], ["literal", ["country", "continent"]]],
        layout: {
          "text-field": NAME,
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 0, 10, 4, 12, 7, 15],
          "text-letter-spacing": 0.12,
          "text-max-width": 7,
          "text-padding": 6
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": "rgba(4,10,18,.9)",
          "text-halo-width": 1.6
        }
      },
      /* State and province names. */
      {
        id: "name-state",
        type: "symbol",
        source: "vec",
        "source-layer": "place",
        minzoom: 3,
        maxzoom: 9,
        filter: ["in", ["get", "class"], ["literal", ["state", "province"]]],
        layout: {
          "text-field": NAME,
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 3, 10, 6, 12, 8, 13],
          "text-letter-spacing": 0.08,
          "text-max-width": 8,
          "text-padding": 4
        },
        paint: {
          "text-color": "#e8eef6",
          "text-halo-color": "rgba(4,10,18,.9)",
          "text-halo-width": 1.4
        }
      },
      /* City and town names. */
      {
        id: "name-city",
        type: "symbol",
        source: "vec",
        "source-layer": "place",
        minzoom: 4,
        filter: ["in", ["get", "class"], ["literal", ["city", "town"]]],
        layout: {
          "text-field": NAME,
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 4, 10, 8, 12, 12, 13],
          "text-max-width": 8,
          "text-padding": 3
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": "rgba(4,10,18,.92)",
          "text-halo-width": 1.5
        }
      },
      /* Small places, only when zoomed in. */
      {
        id: "name-village",
        type: "symbol",
        source: "vec",
        "source-layer": "place",
        minzoom: 9,
        filter: ["in", ["get", "class"], ["literal", ["village", "hamlet", "suburb"]]],
        layout: {
          "text-field": NAME,
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 9, 10, 13, 12],
          "text-max-width": 8,
          "text-padding": 3
        },
        paint: {
          "text-color": "#dbe6f2",
          "text-halo-color": "rgba(4,10,18,.92)",
          "text-halo-width": 1.4
        }
      },
      /* Island names. */
      {
        id: "name-island",
        type: "symbol",
        source: "vec",
        "source-layer": "place",
        minzoom: 3,
        maxzoom: 12,
        filter: ["==", ["get", "class"], "island"],
        layout: {
          "text-field": NAME,
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 3, 10, 8, 12],
          "text-max-width": 8,
          "text-padding": 4
        },
        paint: {
          "text-color": "#d8ecff",
          "text-halo-color": "rgba(4,10,18,.9)",
          "text-halo-width": 1.3
        }
      }
    ];
  }

  function styleFor(date) {
    var c = cfg();
    return {
      version: 8,
      glyphs: GLYPHS,
      sources: {
        gibs: {
          type: "raster",
          tiles: [template(date)],
          tileSize: 256,
          maxzoom: c.maxzoom,
          attribution: "Imagery: NASA GIBS"
        },
        vec: {
          type: "vector",
          url: VECTOR,
          attribution: "Map data: OpenFreeMap, © OpenStreetMap"
        }
      },
      layers: [
        { id: "bg", type: "background", paint: { "background-color": "#070b10" } },
        {
          id: "gibs",
          type: "raster",
          source: "gibs",
          paint: { "raster-fade-duration": 120, "raster-opacity": 1 }
        }
      ].concat(overlayLayers())
    };
  }

  /* ---------- the view in the URL ---------- */

  function writeHash() {
    if (!mapA) return;
    var c = mapA.getCenter();
    var hash = "#map=" + mapA.getZoom().toFixed(2) +
      "/" + c.lat.toFixed(4) + "/" + c.lng.toFixed(4) +
      "&date=" + currentDate() +
      "&layer=" + state.layer +
      "&compare=" + (state.compare ? "1" : "0");
    if (location.hash !== hash) {
      history.replaceState(null, "", hash);
    }
  }

  function readHash() {
    var raw = location.hash.replace(/^#/, "");
    if (!raw) return {};

    var pairs = {};
    raw.split("&").forEach(function (kv) {
      var i = kv.indexOf("=");
      if (i > 0) pairs[kv.slice(0, i)] = decodeURIComponent(kv.slice(i + 1));
    });

    var res = {};

    if (pairs.map) {
      var p = pairs.map.split("/");
      var z = parseFloat(p[0]);
      var lat = parseFloat(p[1]);
      var lng = parseFloat(p[2]);
      if (p.length === 3 && isFinite(z) && isFinite(lat) && isFinite(lng)) {
        res.zoom = Math.max(1, Math.min(14, z));
        res.center = [
          Math.max(-180, Math.min(180, lng)),
          Math.max(-85, Math.min(85, lat))
        ];
      }
    }

    if (pairs.date && /^\d{4}-\d{2}-\d{2}$/.test(pairs.date)) res.date = pairs.date;
    if (pairs.layer && LAYERS[pairs.layer]) res.layer = pairs.layer;
    if (pairs.compare === "1") res.compare = true;

    return res;
  }

  /* ---------- start from the link, or from the default view ---------- */

  var link = readHash();
  var linkedDate = false;

  if (link.layer) {
    state.layer = link.layer;
    layerSelect.value = link.layer;
  }

  if (link.compare) {
    state.compare = true;
    compareBox.checked = true;
  }

  if (link.date) {
    linkedDate = true;
    var back = daysAgoOf(link.date);
    var inner = Math.max(MIN_BACK, Math.min(MAX_BACK, back));

    if (inner !== back) {
      state.note = "The shared date " + fmt(link.date) +
        " is outside the 8-week window, so the nearest date is shown.";
    }

    state.offset = inner;
  }

  slider.value = String(state.offset);

  var view = {
    center: link.center || START.center,
    zoom: link.zoom || START.zoom
  };

  /* ---------- maps ---------- */

  if (typeof maplibregl === "undefined") {
    loading.textContent = "The map library did not load. Check your network and reload.";
    return;
  }

  var mapA, mapB;

  try {
    mapA = new maplibregl.Map({
      container: "mapA",
      style: styleFor(currentDate()),
      center: view.center,
      zoom: view.zoom,
      attributionControl: { compact: true },
      maxZoom: 14
    });

    mapB = new maplibregl.Map({
      container: "mapB",
      style: styleFor(compareDate()),
      center: view.center,
      zoom: view.zoom,
      attributionControl: false,
      maxZoom: 14
    });
  } catch (err) {
    loading.textContent = "The map could not start: " + err.message;
    return;
  }

  var syncing = false;

  function sync(from, to) {
    from.on("move", function () {
      if (syncing) return;
      syncing = true;
      to.jumpTo({
        center: from.getCenter(),
        zoom: from.getZoom(),
        bearing: from.getBearing(),
        pitch: from.getPitch()
      });
      syncing = false;
    });
  }

  sync(mapA, mapB);
  sync(mapB, mapA);

  mapA.on("load", function () {
    loading.hidden = true;
  });

  mapA.on("error", function (e) {
    if (e && e.error && /load/i.test(e.error.message || "")) {
      statusEl.textContent = "A map request failed. Try another date or reload the page.";
      statusEl.classList.add("warn");
    }
  });

  /* ---------- set the date on both maps ---------- */

  function setSourceDate(map, date) {
    var src = map.getSource("gibs");
    if (!src) return;
    if (typeof src.setTiles === "function") {
      src.setTiles([template(date)]);
    } else {
      map.setStyle(styleFor(date));
    }
  }

  function applyDates() {
    var sel = currentDate();
    var prev = compareDate();

    setSourceDate(mapA, sel);
    setSourceDate(mapB, prev);

    dateOut.textContent = fmt(sel);
    chipB.innerHTML = "<b>Selected</b> · " + fmt(sel);
    chipA.innerHTML = "<b>4 weeks ago</b> · " + fmt(prev);
    slider.setAttribute("aria-valuetext", fmt(sel));

    refreshStatus();
    writeHash();
  }

  /* ---------- data check ---------- */

  function tileFor(map, z, date) {
    var c = map.getCenter();
    var zoom = Math.max(3, Math.min(Math.round(z), cfg().maxzoom));
    var n = Math.pow(2, zoom);
    var lat = Math.max(-85, Math.min(85, c.lat));
    var rad = (lat * Math.PI) / 180;
    var x = Math.floor(((c.lng + 180) / 360) * n);
    var y = Math.floor(
      ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n
    );
    x = Math.max(0, Math.min(n - 1, x));
    y = Math.max(0, Math.min(n - 1, y));
    return tileUrl(date, zoom, x, y);
  }

  /* Load one tile and look at its pixels, so an empty day is not reported as full.
     GIBS sends access-control-allow-origin: *, so the canvas read-back is allowed. */
  function readTile(url) {
    return new Promise(function (resolve) {
      var img = new Image();
      img.crossOrigin = "anonymous";

      img.onload = function () {
        try {
          var c = document.createElement("canvas");
          c.width = img.naturalWidth || 256;
          c.height = img.naturalHeight || 256;
          var ctx = c.getContext("2d");
          ctx.drawImage(img, 0, 0);
          var px = ctx.getImageData(0, 0, c.width, c.height).data;
          var filled = 0;
          var bright = 0;
          var lum = 0;
          var total = px.length / 4;
          for (var i = 0; i < px.length; i += 4) {
            if (px[i + 3] > 8) {
              filled++;
              lum += (px[i] + px[i + 1] + px[i + 2]) / 3;
            }
            if (px[i] > 225 && px[i + 1] > 225 && px[i + 2] > 225) bright++;
          }
          /* mean brightness of the pixels that exist, 0 to 255 */
          var mean = filled ? lum / filled : 0;
          resolve({ file: true, coverage: filled / total, bright: bright / total, mean: mean });
        } catch (err) {
          resolve({ file: true, coverage: -1, bright: 0 });
        }
      };

      img.onerror = function () {
        resolve({ file: false, coverage: 0, bright: 0 });
      };

      img.src = url;
    });
  }

  function judge(res) {
    if (!res.file) return { ok: false, why: "NASA has no tile file for that date" };
    if (res.coverage < 0.02) return { ok: false, why: "the tile is empty here for that date" };
    /* MODIS is a JPEG, so a day with no data comes back as a black square, not as a gap. */
    if (res.mean < 6) return { ok: false, why: "NASA has no image pixels here for that date" };
    return { ok: true, why: "" };
  }

  function refreshStatus() {
    var seq = ++state.probeSeq;
    var zoomA = mapA.getZoom();
    var zoomB = mapB.getZoom();
    var sel = currentDate();
    var prev = compareDate();
    var jobs = [readTile(tileFor(mapA, zoomA, sel))];

    if (state.compare) jobs.push(readTile(tileFor(mapB, zoomB, prev)));

    statusEl.classList.remove("warn");
    statusEl.textContent = "Checking imagery for this area…";

    Promise.all(jobs).then(function (r) {
      if (seq !== state.probeSeq) return;

      var now = judge(r[0]);
      var then = state.compare ? judge(r[1]) : { ok: true };
      var parts = [];
      var warn = false;

      if (!now.ok) {
        warn = true;
        parts.push("Selected date: " + now.why + ". Try another date.");
      }

      if (state.compare && !then.ok) {
        warn = true;
        parts.push("Date 4 weeks ago: " + then.why + ". Try another date.");
      }

      if (!parts.length) {
        parts.push(
          state.compare
            ? "Imagery found for both dates. Clouds are not removed, so white or grey is usually cloud."
            : "Imagery found for this date. Clouds are not removed, so white or grey is usually cloud."
        );
      }

      if (state.note) {
        parts.push(state.note);
        state.note = "";
      }

      statusEl.textContent = parts.join(" ");
      if (warn) statusEl.classList.add("warn");
    });
  }

  /* Find the newest date that has pixels here, and skip a mostly-white (cloudy) day
     when a clearer one is close by. This keeps the first view useful. */
  function findNewest() {
    var fallback = null;

    function step(off) {
      if (off > MIN_BACK + 13) {
        if (fallback !== null) use(fallback);
        return;
      }

      var date = isoDaysAgo(off);

      readTile(tileFor(mapA, mapA.getZoom(), date)).then(function (res) {
        var hasPixels = res.file && res.coverage > 0.02 && res.mean >= 6;

        if (hasPixels && res.bright < 0.55) {
          use(off);
          return;
        }

        if (hasPixels && fallback === null) fallback = off;
        step(off + 1);
      });
    }

    function use(off) {
      state.offset = off;
      slider.value = String(off);
      state.note = "Jumped to " + fmt(isoDaysAgo(off)) + ", the newest date with open sky here.";
      applyDates();
    }

    step(MIN_BACK);
  }

  /* ---------- controls ---------- */

  function setSplit(fraction) {
    state.split = Math.max(0.02, Math.min(0.98, fraction));
    stage.style.setProperty("--split", state.compare ? state.split * 100 + "%" : "0%");
  }

  function setCompare(on) {
    state.compare = on;
    if (on) {
      handle.hidden = false;
      chipA.hidden = false;
      setSplit(state.split);
      mapB.jumpTo({
        center: mapA.getCenter(), zoom: mapA.getZoom(),
        bearing: mapA.getBearing(), pitch: mapA.getPitch()
      });
    } else {
      handle.hidden = true;
      chipA.hidden = true;
      setSplit(state.split);
    }
    refreshStatus();
    writeHash();
  }

  slider.addEventListener("input", function () {
    state.offset = parseInt(slider.value, 10);
    applyDates();
  });

  compareBox.addEventListener("change", function () {
    setCompare(compareBox.checked);
  });

  layerSelect.addEventListener("change", function () {
    state.layer = layerSelect.value;
    mapA.setStyle(styleFor(currentDate()));
    mapB.setStyle(styleFor(compareDate()));
    mapA.once("styledata", applyDates);
    mapB.once("styledata", function () {
      mapB.jumpTo({
        center: mapA.getCenter(), zoom: mapA.getZoom(),
        bearing: mapA.getBearing(), pitch: mapA.getPitch()
      });
    });
  });

  resetBtn.addEventListener("click", function () {
    mapA.flyTo({ center: START.center, zoom: START.zoom, duration: 700 });
  });

  mapA.on("moveend", function () {
    refreshStatus();
    writeHash();
  });

  /* drag the divider */

  var dragging = false;

  function moveTo(clientX) {
    var box = stage.getBoundingClientRect();
    setSplit((clientX - box.left) / box.width);
  }

  handle.addEventListener("pointerdown", function (e) {
    dragging = true;
    handle.setPointerCapture(e.pointerId);
    e.preventDefault();
  });

  handle.addEventListener("pointermove", function (e) {
    if (!dragging) return;
    moveTo(e.clientX);
  });

  handle.addEventListener("pointerup", function (e) {
    dragging = false;
    if (handle.hasPointerCapture && handle.hasPointerCapture(e.pointerId)) {
      handle.releasePointerCapture(e.pointerId);
    }
    refreshStatus();
  });

  handle.addEventListener("keydown", function (e) {
    var step = e.shiftKey ? 0.1 : 0.02;
    if (e.key === "ArrowLeft") { setSplit(state.split - step); e.preventDefault(); }
    if (e.key === "ArrowRight") { setSplit(state.split + step); e.preventDefault(); }
  });

  /* start */

  setSplit(0.5);
  setCompare(state.compare);
  applyDates();

  if (!linkedDate) findNewest();
})();
