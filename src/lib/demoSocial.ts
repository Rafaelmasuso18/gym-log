import { catalogId } from "./domain/catalog.ts";
import { addDays } from "./domain/dates.ts";
import { reconcileActivity } from "./data/activity.ts";
import type { GymDB } from "./data/db.ts";
import type { SharedRoutine } from "./data/routineShare.ts";
import type { ActivityDetail } from "./data/types.ts";
import { normalizeCode, type FeedItem, type FriendEntry, type InboxItem, type RankingRow, type SocialApi } from "./social.ts";

/**
 * Amigos de ejemplo para el modo demo (no hay servidor ni otros usuarios). Todo vive en memoria y se
 * reinicia al recargar. Tu propia actividad sale de tus entrenos de verdad (de la demo).
 */
interface FakeFriend {
  id: string;
  nombre: string;
  pesos: boolean;
  /** días hacia atrás en los que entrenó */
  dias: number[];
  titulos: string[];
  detalle: ActivityDetail[];
  volumen: number;
}

const LAURA = "00000000-0000-4000-8000-00000000d001";
const MARCOS = "00000000-0000-4000-8000-00000000d002";
const SERGIO = "00000000-0000-4000-8000-00000000d003";

export function demoSocial(db: GymDB, userId: string, today: string, locale: string, tag: string): SocialApi {
  const es = locale.startsWith("es");
  const friends: FakeFriend[] = [
    {
      id: LAURA,
      nombre: "Laura",
      pesos: true,
      dias: [0, 2, 4, 7, 9, 11, 14, 16, 18, 21, 23, 28, 30],
      titulos: es ? ["Pierna", "Torso", "Full body"] : ["Legs", "Upper", "Full body"],
      detalle: [
        { n: es ? "Sentadilla" : "Squat", s: "90 × 5", c: 4 },
        { n: es ? "Peso muerto rumano" : "Romanian deadlift", s: "70 × 8", c: 3 },
        { n: es ? "Plancha" : "Plank", s: "75 s", c: 3 },
      ],
      volumen: 6400,
    },
    {
      id: MARCOS,
      nombre: "Marcos",
      pesos: false,
      dias: [1, 5, 8, 12, 19, 26],
      titulos: es ? ["Empuje", "Tirón"] : ["Push", "Pull"],
      detalle: [],
      volumen: 8200,
    },
  ];
  let list: FriendEntry[] = [
    ...friends.map((f) => ({ friendship_id: `fs-${f.id}`, user_id: f.id, nombre: f.nombre, avatar_path: null, estado: "aceptada" as const, entrante: false, desde: `${addDays(today, -60)}T10:00:00Z` })),
    { friendship_id: `fs-${SERGIO}`, user_id: SERGIO, nombre: "Sergio", avatar_path: null, estado: "pendiente", entrante: true, desde: `${today}T08:00:00Z` },
  ];
  const reactions = new Map<string, { n: number; mine: boolean }>();
  const routine: SharedRoutine = {
    v: 1,
    dias: [
      {
        nombre: es ? "Pierna" : "Legs",
        color: "green",
        ejercicios: [
          { exercise_id: catalogId("squat"), propio: false, nombre: es ? "Sentadilla" : "Squat", grupo: "quads", unilateral: false, equipo: "barra", tiempo: false, series_objetivo: 4, reps_min: 5, reps_max: 8, notas: null, descanso_seg: 180, superserie: null, equipo_rutina: null, segundos_objetivo: null },
          { exercise_id: catalogId("plank"), propio: false, nombre: es ? "Plancha" : "Plank", grupo: "abs", unilateral: false, equipo: "peso_corporal", tiempo: true, series_objetivo: 3, reps_min: 1, reps_max: 1, notas: null, descanso_seg: 60, superserie: null, equipo_rutina: null, segundos_objetivo: 60 },
        ],
      },
    ],
  };
  let inbox: InboxItem[] = [{ id: "demo-routine", de: LAURA, nombre_de: "Laura", nombre: es ? "Pierna de Laura" : "Laura's legs", datos: routine, created_at: `${today}T09:00:00Z` }];

  const accepted = () => new Set(list.filter((f) => f.estado === "aceptada").map((f) => f.user_id));

  function friendFeed(desde: string): FeedItem[] {
    const ok = accepted();
    const out: FeedItem[] = [];
    for (const f of friends) {
      if (!ok.has(f.id)) continue;
      f.dias.forEach((d, i) => {
        const fecha = addDays(today, -d);
        if (fecha < desde) return;
        const id = `demo-${f.id}-${d}`;
        const r = reactions.get(id) ?? { n: (d % 3) + (f.id === LAURA ? 1 : 0), mine: false };
        out.push({
          id,
          user_id: f.id,
          nombre: f.nombre,
          avatar_path: null,
          mio: false,
          fecha,
          titulo: f.titulos[i % f.titulos.length],
          duracion_min: 45 + ((d * 7) % 30),
          series: 14 + (d % 6),
          volumen: f.pesos ? f.volumen + d * 37 : null,
          records: d === 0 || d === 9 ? 1 : 0,
          detalle: f.pesos ? f.detalle : null,
          reacciones: r.n,
          reaccionado: r.mine,
          created_at: `${fecha}T18:00:00Z`,
        });
      });
    }
    return out;
  }

  async function mine(desde: string): Promise<FeedItem[]> {
    await reconcileActivity(db, userId, today, locale, tag);
    const rows = (await db.activity.where("fecha").aboveOrEqual(desde).toArray()).filter((a) => !a.deleted_at);
    return rows.map((a) => {
      const r = reactions.get(a.id) ?? { n: 1, mine: false };
      return {
        id: a.id,
        user_id: userId,
        nombre: "Demo",
        avatar_path: null,
        mio: true,
        fecha: a.fecha,
        titulo: a.titulo,
        duracion_min: a.duracion_min,
        series: a.series,
        volumen: a.volumen,
        records: a.records,
        detalle: a.detalle,
        reacciones: r.n,
        reaccionado: r.mine,
        created_at: a.created_at ?? `${a.fecha}T12:00:00Z`,
      };
    });
  }

  return {
    async send(code) {
      const c = normalizeCode(code);
      if (c.length !== 10) return "not_found";
      if (list.some((f) => f.user_id === `demo-${c}`)) return "already";
      list = [...list, { friendship_id: `fs-${c}`, user_id: `demo-${c}`, nombre: es ? "Nuevo amigo" : "New friend", avatar_path: null, estado: "pendiente", entrante: false, desde: new Date().toISOString() }];
      return "sent";
    },
    async respond(fid, accept) {
      list = accept ? list.map((f) => (f.friendship_id === fid ? { ...f, estado: "aceptada" } : f)) : list.filter((f) => f.friendship_id !== fid);
    },
    async remove(other) {
      list = list.filter((f) => f.user_id !== other);
    },
    async block(other) {
      list = list.map((f) => (f.user_id === other ? { ...f, estado: "bloqueada" } : f));
      inbox = inbox.filter((i) => i.de !== other);
    },
    async resetCode() {
      const c = Array.from({ length: 10 }, () => "0123456789ABCDEF"[Math.floor(Math.random() * 16)]).join("");
      await db.profile.update(userId, { codigo_amigo: c });
      return c;
    },
    list: async () => list,
    async feed(desde) {
      return [...friendFeed(desde), ...(await mine(desde))].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.created_at.localeCompare(a.created_at));
    },
    async ranking(desde, hasta) {
      const items = [...friendFeed(desde), ...(await mine(desde))].filter((x) => x.fecha <= hasta);
      const by = new Map<string, RankingRow>();
      for (const x of items) {
        const r = by.get(x.user_id) ?? { user_id: x.user_id, nombre: x.mio ? "Demo" : x.nombre, avatar_path: null, mio: x.mio, dias: 0, entrenos: 0, volumen: x.volumen === null ? null : 0 };
        r.entrenos++;
        if (x.volumen !== null && r.volumen !== null) r.volumen += x.volumen;
        by.set(x.user_id, r);
      }
      for (const [u, r] of by) r.dias = new Set(items.filter((x) => x.user_id === u).map((x) => x.fecha)).size;
      if (![...by.values()].some((r) => r.mio)) by.set(userId, { user_id: userId, nombre: "Demo", avatar_path: null, mio: true, dias: 0, entrenos: 0, volumen: 0 });
      return [...by.values()];
    },
    async react(id) {
      const cur = reactions.get(id) ?? { n: friendFeed("0000-01-01").find((x) => x.id === id)?.reacciones ?? 0, mine: false };
      const next = { n: cur.n + (cur.mine ? -1 : 1), mine: !cur.mine };
      reactions.set(id, next);
      return next.mine;
    },
    async sendRoutine() {},
    inbox: async () => inbox,
    async dismissRoutine(id) {
      inbox = inbox.filter((i) => i.id !== id);
    },
    async setPrivacy(patch) {
      await db.profile.update(userId, patch);
    },
    avatarUrls: async () => new Map(),
  };
}
