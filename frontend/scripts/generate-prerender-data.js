const fs = require("fs/promises");
const path = require("path");

const trimTrailingSlash = (value = "") => value.replace(/\/+$/, "");
const siteUrl = trimTrailingSlash(process.env.REACT_APP_SITE_URL || "https://d-billet.com");
const backendUrl = trimTrailingSlash(process.env.REACT_APP_BACKEND_URL || siteUrl);
const apiBase = `${backendUrl}/api`;
const outputDir = path.join(__dirname, "..", "public", "prerender-data");


// Fallbacks for a build that cannot reach the API. They end up in indexed HTML,
// so they stay short, accented, and true.
const DEFAULT_TERMS = {
  title: "Conditions d'utilisation",
  content: `## Objet
D-BILLET permet de réserver en ligne des billets d'événements, de train et de ferry à Djibouti.

## Réservation
Une réservation est valable après confirmation du paiement et émission du billet.

## Contact
contact@d-billet.com ou +253 77 69 48 12.`,
};

const DEFAULT_LEGAL_PAGES = {
  mentions: {
    title: "Mentions légales",
    content: `## Éditeur
D-BILLET est un service d'AMD Digital, Djibouti-Ville, République de Djibouti.

## Contact
contact@d-billet.com ou +253 77 69 48 12.`,
  },
  cgv: {
    title: "Conditions générales de vente",
    content: `## Prix
Les prix sont affichés en francs djiboutiens avant la confirmation de la commande.

## Confirmation
Le billet est émis une fois le paiement validé.

## Contrôle
Le billet et une pièce d'identité peuvent être demandés à l'entrée ou à l'embarquement.`,
  },
  refund: {
    title: "Politique de remboursement",
    content: `## Demander un remboursement
Contactez l'assistance avec la référence du billet : contact@d-billet.com ou +253 77 69 48 12.`,
  },
  privacy: {
    title: "Politique de confidentialité",
    content: `## Données collectées
Les données demandées servent à gérer la réservation, le billet et l'assistance.`,
  },
  support: {
    title: "Support client",
    content: `## Assistance
contact@d-billet.com ou +253 77 69 48 12.`,
  },
};

const DEFAULT_FERRY_SCHEDULE = {
  schedule: [
    { day: "monday", day_label: "Lundi", active: false, destination: null },
    {
      day: "tuesday",
      day_label: "Mardi",
      active: true,
      destination: "Tadjoura",
      departure_time: "08:00",
      return_time: "12:00",
    },
    { day: "wednesday", day_label: "Mercredi", active: false, destination: null },
    {
      day: "thursday",
      day_label: "Jeudi",
      active: true,
      destination: "Tadjoura/Obock",
      routes: [
        { destination: "Tadjoura", departure_time: "13:00", return_time: "15:00" },
        { destination: "Obock", departure_time: "09:00", return_time: "14:00" },
      ],
    },
    {
      day: "friday",
      day_label: "Vendredi",
      active: true,
      destination: "Tadjoura",
      departure_time: "08:00",
      return_time: "13:00",
    },
    {
      day: "saturday",
      day_label: "Samedi",
      active: true,
      destination: "Tadjoura/Obock",
      routes: [
        { destination: "Tadjoura", departure_time: "08:00", return_time: "12:00" },
        { destination: "Obock", departure_time: "08:00", return_time: "13:00" },
      ],
    },
    { day: "sunday", day_label: "Dimanche", active: false, destination: null },
  ],
  passenger_price: 1100,
  child_free_age: 10,
  vehicle_types: [],
};

function slugify(value = "") {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

async function fetchJson(pathname, fallback) {
  const url = `${apiBase}${pathname}`;

  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`);
    }

    return await response.json();
  } catch (error) {
    console.warn(`[prerender] fallback for ${pathname}: ${error.message}`);
    return fallback;
  }
}

async function writeJson(relativePath, data) {
  const filePath = path.join(outputDir, relativePath);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

async function main() {
  await fs.rm(outputDir, { recursive: true, force: true });

  const [events, testimonials, ferrySchedule, terms] = await Promise.all([
    fetchJson("/events", []),
    fetchJson("/testimonials", []),
    fetchJson("/ferry/schedule", DEFAULT_FERRY_SCHEDULE),
    fetchJson("/terms", DEFAULT_TERMS),
  ]);

  const normalizedEvents = Array.isArray(events) ? events : [];

  await writeJson("home.json", {
    events: normalizedEvents,
    testimonials: Array.isArray(testimonials) ? testimonials : [],
    generated_at: new Date().toISOString(),
  });

  await Promise.all(
    normalizedEvents.map(async (event) => {
      const detail = await fetchJson(`/events/${event.id}`, event);
      await writeJson(path.join("events", `${event.id}.json`), detail);
    })
  );

  await writeJson("routes.json", normalizedEvents.map((event) => `/events/${event.id}/${event.slug || slugify(event.title)}`));
  await writeJson("ferry-schedule.json", ferrySchedule);
  await writeJson("terms.json", terms);
  await Promise.all(
    Object.entries(DEFAULT_LEGAL_PAGES).map(async ([page, fallback]) =>
      writeJson(`legal-${page}.json`, await fetchJson(`/legal/${page}`, fallback))
    )
  );

  console.log(`[prerender] prepared ${normalizedEvents.length} event pages`);
}

main().catch((error) => {
  console.error("[prerender] generation failed", error);
  process.exitCode = 1;
});
