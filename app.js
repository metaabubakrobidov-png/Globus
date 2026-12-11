
"use strict";

/* =====================================
   WORLD ATLAS — MAIN JAVASCRIPT
===================================== */

const API_URL = "https://restcountries.com/v3.1/all?fields=name,cca2,cca3,capital,flags,population,area,region,subregion,languages,currencies,timezones,idd,tld,borders,latlng,landlocked,maps,translations";

const GEO_URLS = [
  "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson",
  "https://raw.githubusercontent.com/datasets/geo-countries/master/data/countries.geojson"
];

let countries = [];
let geoData = null;
let map = null;
let geoLayer = null;
let activeCountry = null;
let activeFilter = "all";
let visibleCount = 24;
let currentView = "2d";
let heroGlobe = null;
let mainGlobe = null;
let saved = JSON.parse(localStorage.getItem("worldAtlasSaved") || "[]");

const $ = id => document.getElementById(id);

const normalize = value => String(value || "")
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLowerCase()
  .replace(/[^a-z0-9]/g, "");

const number = value => Number(value || 0).toLocaleString("en-US");

const countryName = country =>
  country?.translations?.uzb?.common ||
  country?.name?.common ||
  "Noma’lum davlat";

const nativeName = country => {
  const names = country?.name?.nativeName;
  if (!names) return countryName(country);
  const first = Object.values(names)[0];
  return first?.common || countryName(country);
};

function findCountry(name) {
  const key = normalize(name);
  if (!key) return null;

  const aliases = {
    "unitedstatesofamerica": "unitedstates",
    "usa": "unitedstates",
    "unitedstates": "unitedstates",
    "russianfederation": "russia",
    "southkorea": "southkorea",
    "republicofkorea": "southkorea",
    "northkorea": "northkorea",
    "democraticpeoplesrepublicofkorea": "northkorea",
    "turkiye": "turkey",
    "türkiye": "turkey",
    "iranislamicrepublicof": "iran",
    "vietname": "vietnam",
    "viet nam": "vietnam",
    "ivorycoast": "cotedivoire",
    "cotedivoire": "cotedivoire",
    "czechrepublic": "czechia",
    "swaziland": "eswatini",
    "burma": "myanmar",
    "congorepublic": "congo",
    "democraticrepublicofthecongo": "democraticrepublicofthecongo",
    "drcongo": "democraticrepublicofthecongo",
    "tanzaniaunitedrepublicof": "tanzania",
    "bolivia": "bolivia",
    "venezuela": "venezuela",
    "brunei": "brunei",
    "laos": "laos",
    "moldova": "moldova",
    "palestine": "palestine",
    "taiwan": "taiwan"
  };

  const wanted = aliases[key] || key;

  return countries.find(c => {
    const names = [
      c.name?.common,
      c.name?.official,
      c.cca2,
      c.cca3,
      ...Object.values(c.translations || {}).map(x => x?.common)
    ].filter(Boolean).map(normalize);

    return names.includes(wanted);
  }) || countries.find(c =>
    normalize(c.name?.common).includes(wanted) ||
    wanted.includes(normalize(c.name?.common))
  ) || null;
}

function featureName(feature) {
  const p = feature?.properties || {};
  return p.ADMIN || p.NAME || p.name || p.NAME_EN || p.SOVEREIGNT || "";
}

function setStatus(message) {
  if ($("mapStatus")) $("mapStatus").textContent = message;
}

function showError(message) {
  setStatus(message);
}

/* =====================================
   LOAD DATA
===================================== */

async function loadCountries() {
  try {
    const response = await fetch(API_URL);
    if (!response.ok) throw new Error("Davlatlar API javob bermadi.");

    const data = await response.json();
    countries = data.filter(c => c.name?.common && c.cca2);
    countries.sort((a, b) => countryName(a).localeCompare(countryName(b)));

    $("statCountries").textContent = countries.length;
    renderCountryList();
    renderSaved();
    updateSavedCount();

    if (activeCountry) showCountry(activeCountry);
    return true;
  } catch (error) {
    console.error("Countries API:", error);
    setStatus("Davlat ma’lumotlarini yuklab bo‘lmadi. Internetni tekshiring.");
    $("countryList").innerHTML =
      '<p class="empty-message">Davlatlar ro‘yxatini yuklash imkoni bo‘lmadi. Internetga ulaning va sahifani yangilang.</p>';
    return false;
  }
}

async function loadGeoJSON() {
  for (const url of GEO_URLS) {
    try {
      const response = await fetch(url);
      if (!response.ok) continue;

      const data = await response.json();
      if (data?.features?.length) return data;
    } catch (error) {
      console.warn("GeoJSON manbasi ishlamadi:", url);
    }
  }

  throw new Error("Xarita geografik ma’lumotlarini yuklab bo‘lmadi.");
}

/* =====================================
   2D LEAFLET MAP
===================================== */

function initializeMap() {
  const container = $("worldMap");

  if (!container) {
    console.error("worldMap elementi topilmadi.");
    return;
  }

  if (!window.L) {
    container.innerHTML = '<p class="map-error">Xarita kutubxonasi yuklanmadi. Internetni tekshiring.</p>';
    return;
  }

  if (map) {
    map.remove();
    map = null;
  }

  map = L.map("worldMap", {
    center: [22, 10],
    zoom: 2,
    minZoom: 2,
    maxZoom: 8,
    worldCopyJump: true
  });

  L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; CARTO',
    subdomains: "abcd",
    maxZoom: 19
  }).addTo(map);

  if (geoData) drawCountryBorders();

  setStatus("2D xarita tayyor.");
  setTimeout(() => map.invalidateSize(), 250);
}

function drawCountryBorders() {
  if (!map || !geoData || !window.L) return;

  if (geoLayer) map.removeLayer(geoLayer);

  geoLayer = L.geoJSON(geoData, {
    style: () => ({
      color: "#7394b8",
      weight: 0.8,
      fillColor: "#8bb9e8",
      fillOpacity: 0.25
    }),

    onEachFeature: (feature, layer) => {
      const name = featureName(feature);
      const country = findCountry(name);

      layer.bindTooltip(country ? countryName(country) : name, {
        sticky: true
      });

      layer.on("mouseover", () => {
        layer.setStyle({
          fillColor: "#2878ff",
          fillOpacity: 0.6,
          weight: 1.5,
          color: "#ffffff"
        });
      });

      layer.on("mouseout", () => {
        geoLayer.resetStyle(layer);
      });

      layer.on("click", () => {
        if (country) {
          showCountry(country);
          focusCountry(country);
        } else {
          setStatus(name + " uchun batafsil ma’lumot topilmadi.");
        }
      });
    }
  }).addTo(map);
}

function focusCountry(country) {
  if (!map || !country?.latlng?.length) return;

  map.flyTo(
    [country.latlng[0], country.latlng[1]],
    4,
    { duration: 1.2 }
  );
}

function resetMap() {
  if (map) map.flyTo([22, 10], 2, { duration: 1 });
}

/* =====================================
   COUNTRY INFORMATION
===================================== */

function showCountry(country) {
  if (!country) return;

  activeCountry = country;

  $("countryPlaceholder").classList.add("hidden");
  $("countryDetails").classList.remove("hidden");

  $("countryFlag").src = country.flags?.svg || country.flags?.png || "";
  $("countryFlag").alt = countryName(country) + " bayrog‘i";
  $("countryName").textContent = countryName(country);
  $("countryNative").textContent = nativeName(country);

  $("capital").textContent = country.capital?.join(", ") || "Ma’lumot yo‘q";
  $("area").textContent = country.area
    ? number(Math.round(country.area)) + " km²"
    : "Ma’lumot yo‘q";

  $("population").textContent = country.population
    ? number(country.population)
    : "Ma’lumot yo‘q";

  $("continent").textContent = translateRegion(country.region);
  $("region").textContent = country.subregion || "Ma’lumot yo‘q";

  const currencies = country.currencies
    ? Object.values(country.currencies).map(c => `${c.name} (${c.symbol || ""})`).join(", ")
    : "Ma’lumot yo‘q";

  const languages = country.languages
    ? Object.values(country.languages).join(", ")
    : "Ma’lumot yo‘q";

  $("currency").textContent = currencies;
  $("languages").textContent = languages;

  $("callingCode").textContent =
    (country.idd?.root || "") + (country.idd?.suffixes?.[0] || "");

  $("domain").textContent = country.tld?.join(", ") || "Ma’lumot yo‘q";
  $("timezone").textContent = country.timezones?.slice(0, 3).join(", ") || "Ma’lumot yo‘q";
  $("landlocked").textContent = country.landlocked ? "Ha" : "Yo‘q";
  $("borders").textContent = country.borders?.join(", ") || "Dengiz bilan chegaradosh yoki ma’lumot yo‘q";

  $("coordinates").textContent = country.latlng?.length
    ? country.latlng.map(n => Number(n).toFixed(2)).join(", ")
    : "Ma’lumot yo‘q";

  $("description").textContent =
    `${countryName(country)} — ${countryName(country)} davlati. U ${translateRegion(country.region)} qit’asida joylashgan. Poytaxti: ${country.capital?.[0] || "ma’lumot yo‘q"}.`;

  $("specialFact").textContent = getFact(country);

  const wikiName = country.name?.common || "";
  $("wikiLink").href = "https://en.wikipedia.org/wiki/" + encodeURIComponent(wikiName.replace(/ /g, "_"));

  updateSaveButton();
  setStatus(countryName(country) + " tanlandi.");
}

function translateRegion(region) {
  const names = {
    Asia: "Osiyo",
    Europe: "Yevropa",
    Africa: "Afrika",
    "North America": "Shimoliy Amerika",
    "South America": "Janubiy Amerika",
    Oceania: "Okeaniya",
    Antarctic: "Antarktida"
  };
  return names[region] || region || "Ma’lumot yo‘q";
}

function getFact(country) {
  if (country.name.common === "Russia") return "Rossiya hududi bo‘yicha dunyodagi eng katta davlat hisoblanadi.";
  if (country.name.common === "India") return "Hindiston dunyodagi eng ko‘p aholiga ega davlatdir.";
  if (country.name.common === "China") return "Xitoy qadimiy sivilizatsiyalar va boy tarixga ega.";
  if (country.name.common === "Vatican City") return "Vatikan dunyodagi eng kichik mustaqil davlatdir.";
  if (country.name.common === "Japan") return "Yaponiya ko‘plab orollardan tashkil topgan davlat.";
  if (country.name.common === "Brazil") return "Braziliyada Amazonka yomg‘ir o‘rmonlarining katta qismi joylashgan.";
  if (country.name.common === "Egypt") return "Misr qadimiy piramidalari bilan mashhur.";
  if (country.name.common === "Australia") return "Avstraliya ham davlat, ham alohida qit’a sifatida tanilgan.";
  if (country.name.common === "Uzbekistan") return "O‘zbekiston Markaziy Osiyoda joylashgan va ikki karra quruqlik bilan o‘ralgan davlat.";
  return `${countryName(country)} haqida qo‘shimcha ma’lumotlarni Wikipedia orqali o‘rganishingiz mumkin.`;
}

/* =====================================
   SEARCH
===================================== */

function searchCountries(query) {
  const resultsBox = $("searchResults");
  const q = query.trim();

  resultsBox.innerHTML = "";

  if (!q) return;

  if (!countries.length) {
    resultsBox.innerHTML = '<div class="search-result">Davlatlar ma’lumoti hali yuklanmagan.</div>';
    return;
  }

  const key = normalize(q);

  const matches = countries.filter(country => {
    const names = [
      country.name?.common,
      country.name?.official,
      ...Object.values(country.translations || {}).map(t => t?.common),
      country.cca2,
      country.cca3
    ].filter(Boolean);

    return names.some(name => normalize(name).includes(key));
  }).slice(0, 8);

  if (!matches.length) {
    resultsBox.innerHTML = '<div class="search-result">Hech qanday davlat topilmadi.</div>';
    return;
  }

  matches.forEach(country => {
    const item = document.createElement("div");
    item.className = "search-result";

    const img = document.createElement("img");
    img.src = country.flags?.png || "";
    img.alt = "";

    const title = document.createElement("span");
    title.textContent = countryName(country);

    item.append(img, title);

    item.addEventListener("click", () => {
      showCountry(country);
      focusCountry(country);
      $("searchInput").value = countryName(country);
      resultsBox.innerHTML = "";
      $("explore").scrollIntoView({ behavior: "smooth" });
    });

    resultsBox.appendChild(item);
  });
}

$("searchInput").addEventListener("input", e => {
  searchCountries(e.target.value);
});

$("searchClear").addEventListener("click", () => {
  $("searchInput").value = "";
  $("searchResults").innerHTML = "";
  $("searchInput").focus();
});

/* =====================================
   COUNTRY CARDS AND FILTERS
===================================== */

function renderCountryList() {
  const list = $("countryList");
  if (!list) return;

  let filtered = countries;

  if (activeFilter !== "all") {
    filtered = countries.filter(c => c.region === activeFilter);
  }

  const shown = filtered.slice(0, visibleCount);
  list.innerHTML = "";

  shown.forEach(country => {
    const card = document.createElement("article");
    card.className = "country-card";

    const img = document.createElement("img");
    img.src = country.flags?.png || "";
    img.alt = countryName(country);
    img.loading = "lazy";

    const content = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = countryName(country);

    const population = document.createElement("p");
    population.textContent = "Aholi: " + number(country.population);

    content.append(title, population);
    card.append(img, content);

    card.addEventListener("click", () => {
      showCountry(country);
      focusCountry(country);
      $("explore").scrollIntoView({ behavior: "smooth" });
    });

    list.appendChild(card);
  });

  $("loadMore").classList.toggle("hidden", shown.length >= filtered.length);
}

document.querySelectorAll(".filter-btn").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelectorAll(".filter-btn").forEach(b => b.classList.remove("active"));
    button.classList.add("active");

    activeFilter = button.dataset.continent || "all";
    visibleCount = 24;
    renderCountryList();
  });
});

$("loadMore").addEventListener("click", () => {
  visibleCount += 24;
  renderCountryList();
});

/* =====================================
   SAVED COUNTRIES
===================================== */

function updateSavedCount() {
  $("savedCount").textContent = saved.length;
}

function updateSaveButton() {
  if (!activeCountry) return;

  const exists = saved.includes(activeCountry.cca3);
  $("saveCountry").textContent = exists ? "★ Saqlangan" : "☆ Saqlash";
}

$("saveCountry").addEventListener("click", () => {
  if (!activeCountry) return;

  const code = activeCountry.cca3;

  if (saved.includes(code)) {
    saved = saved.filter(item => item !== code);
  } else {
    saved.push(code);
  }

  localStorage.setItem("worldAtlasSaved", JSON.stringify(saved));
  renderSaved();
  updateSavedCount();
  updateSaveButton();
});

function renderSaved() {
  const box = $("savedCountries");
  if (!box) return;

  box.innerHTML = "";

  const savedItems = saved
    .map(code => countries.find(c => c.cca3 === code))
    .filter(Boolean);

  if (!savedItems.length) {
    box.textContent = "Hozircha saqlangan davlat yo‘q.";
    return;
  }

  savedItems.forEach(country => {
    const card = document.createElement("article");
    card.className = "country-card";

    const img = document.createElement("img");
    img.src = country.flags?.png || "";
    img.alt = countryName(country);

    const content = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = countryName(country);

    const remove = document.createElement("button");
    remove.textContent = "Saqlanganlardan o‘chirish";
    remove.className = "remove-saved";
    remove.addEventListener("click", event => {
      event.stopPropagation();
      saved = saved.filter(code => code !== country.cca3);
      localStorage.setItem("worldAtlasSaved", JSON.stringify(saved));
      renderSaved();
      updateSavedCount();
      updateSaveButton();
    });

    content.append(title, remove);
    card.append(img, content);

    card.addEventListener("click", () => {
      showCountry(country);
      focusCountry(country);
      $("explore").scrollIntoView({ behavior: "smooth" });
    });

    box.appendChild(card);
  });
}

/* =====================================
   3D GLOBE
===================================== */

function createGlobe(element, height) {
  if (!window.Globe || !element || !geoData) return null;

  element.innerHTML = "";

  const globe = window.Globe()(element)
    .width(element.clientWidth || 500)
    .height(height)
    .backgroundColor("#071323")
    .showAtmosphere(true)
    .atmosphereColor("#4b9cff")
    .atmosphereAltitude(0.18)
    .globeImageUrl("https://unpkg.com/three-globe/example/img/earth-blue-marble.jpg")
    .bumpImageUrl("https://unpkg.com/three-globe/example/img/earth-topology.png")
    .polygonsData(geoData.features)
    .polygonAltitude(0.008)
    .polygonCapColor(() => "rgba(40,120,255,0.22)")
    .polygonSideColor(() => "rgba(40,120,255,0.12)")
    .polygonStrokeColor(() => "rgba(180,215,255,0.7)")
    .onPolygonHover(feature => {
      element.style.cursor = feature ? "pointer" : "grab";
    })
    .onPolygonClick(feature => {
      if (!feature) return;

      const country = findCountry(featureName(feature));
      if (country) showCountry(country);
    });

  globe.pointOfView({ lat: 20, lng: 10, altitude: 2.3 }, 0);

  return globe;
}

function initializeGlobes() {
  if (!geoData || !window.Globe) {
    console.warn("3D globus uchun ma’lumot yoki kutubxona topilmadi.");
    return;
  }

  const heroElement = $("globeViz");
  const mainElement = $("globeMain");

  if (heroElement) {
    heroGlobe = createGlobe(heroElement, heroElement.clientHeight || 390);
  }

  if (mainElement && currentView === "3d") {
    mainGlobe = createGlobe(mainElement, mainElement.clientHeight || 520);
  }
}

function resizeGlobes() {
  if (heroGlobe && $("globeViz")) {
    heroGlobe.width($("globeViz").clientWidth);
    heroGlobe.height($("globeViz").clientHeight);
  }

  if (mainGlobe && $("globeMain")) {
    mainGlobe.width($("globeMain").clientWidth);
    mainGlobe.height($("globeMain").clientHeight);
  }
}

/* =====================================
   SWITCH 2D / 3D
===================================== */

document.querySelectorAll(".view-btn").forEach(button => {
  button.addEventListener("click", () => {
    const view = button.dataset.view;
    if (view === currentView) return;

    currentView = view;

    document.querySelectorAll(".view-btn").forEach(b => b.classList.remove("active"));
    button.classList.add("active");

    if (view === "2d") {
      $("worldMap").classList.remove("hidden");
      $("globePanel").classList.add("hidden");

      if (map) setTimeout(() => map.invalidateSize(), 100);
      setStatus("2D xarita rejimi.");
    } else {
      $("worldMap").classList.add("hidden");
      $("globePanel").classList.remove("hidden");

      if (!mainGlobe) {
        mainGlobe = createGlobe($("globeMain"), $("globePanel").clientHeight || 520);
      }

      setTimeout(resizeGlobes, 150);
      setStatus("3D globus rejimi.");
    }
  });
});

/* =====================================
   MAP CONTROLS
===================================== */

$("zoomIn").addEventListener("click", () => {
  if (currentView === "2d" && map) map.zoomIn();
  else if (mainGlobe) {
    const pov = mainGlobe.pointOfView();
    mainGlobe.pointOfView({ ...pov, altitude: Math.max(0.7, pov.altitude * 0.75) }, 400);
  }
});

$("zoomOut").addEventListener("click", () => {
  if (currentView === "2d" && map) map.zoomOut();
  else if (mainGlobe) {
    const pov = mainGlobe.pointOfView();
    mainGlobe.pointOfView({ ...pov, altitude: Math.min(5, pov.altitude * 1.3) }, 400);
  }
});

$("resetMap").addEventListener("click", () => {
  if (currentView === "2d") {
    resetMap();
  } else if (mainGlobe) {
    mainGlobe.pointOfView({ lat: 20, lng: 10, altitude: 2.3 }, 800);
  }
});

/* =====================================
   THEME
===================================== */

const savedTheme = localStorage.getItem("worldAtlasTheme");

if (savedTheme === "dark") {
  document.body.classList.add("dark");
}

function updateThemeButton() {
  $("themeBtn").textContent = document.body.classList.contains("dark") ? "☀️" : "🌙";
}

updateThemeButton();

$("themeBtn").addEventListener("click", () => {
  document.body.classList.toggle("dark");

  const dark = document.body.classList.contains("dark");
  localStorage.setItem("worldAtlasTheme", dark ? "dark" : "light");

  updateThemeButton();
});

/* =====================================
   START APPLICATION
===================================== */

async function startApp() {
  setStatus("Xarita ma’lumotlari yuklanmoqda...");

  const countryPromise = loadCountries();

  try {
    geoData = await loadGeoJSON();

    initializeMap();
    initializeGlobes();
  } catch (error) {
    console.error("Map loading error:", error);
    showError("Xarita yuklanmadi. Internet aloqasini tekshiring.");
    $("worldMap").innerHTML =
      '<div class="map-error">Xarita ma’lumotlari yuklanmadi. Sahifani yangilang yoki internetni tekshiring.</div>';
  }

  await countryPromise;

  if (countries.length) {
    setStatus("WORLD ATLAS tayyor. Davlatni tanlang.");
  }

  updateSavedCount();
  renderSaved();
}

window.addEventListener("resize", resizeGlobes);

startApp();
