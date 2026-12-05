---
name: pendientes
description: Lo que quedó sin verificar o sin documentar al cerrar una sesión; se lee al abrir y se tacha al resolverse. Actualizado el 2026-12-05 (Twitch: la 1.0.13 preparada sin publicar, a la espera de los primeros cortes en la pestaña de Fran; YouTube en el PC del trabajo sigue abierto).
metadata:
  type: project
---

**Why:** Fran lo pidió el 2026-11-04 ("todo lo que tengas pendiente déjalo en una lista de pendientes por si cierro la
sesión sin verificar lo que pides"): él no siempre puede hacer en el momento lo que una sesión le pide (recargar la
extensión, forzar un registro), y la siguiente sesión tiene que saber qué quedó a medias sin releer el historial.

**How to apply:** leer esto al abrir sesión. Cada punto dice qué falta, cómo se comprueba y qué resultado lo cierra.
Al cerrarlo, quitarlo de aquí (si deja lección, va a su memoria o al `CLAUDE.md`) y commitear. Lo que Fran tiene que
hacer él va marcado **(Fran)**.

## Pendiente a 2026-12-05

T1. **(Fran) Recargar la extensión en `chrome://extensions`** (el `dist/` ya lleva el build del 2026-12-05) y F5 en
   las pestañas de Twitch abiertas. Se cierra cuando el popup diga **1.0.13**.

T2. **Los primeros midrolls con la 1.0.13 en la pestaña de Fran.** Desde ~el 1 de diciembre el midroll llega a todos
   los tokens y el player pasa el pod congelado (memoria `twitch-el-midroll-llega-a-todos-los-tokens`); eso sigue
   igual. Lo que hay que leer en `npm run records -- --since=2026-12-05`:
   - **el final del corte**: `pageKept` (o `pageRebased live` si hubo respaldo hasta el final), `tail=N`, y **ningún**
     `stallRestart why=clock` ni `sequenceRestart` en los 30 s siguientes; en las muestras, sin tramo `paused` tras
     volver el directo. Se cierra con tres cortes así. Si vuelve a pararse, lo primero son las playlists del registro:
     `newest` de cada `delivered` alrededor del fin del corte, que no debe bajar.
   - **`verdicts`**: qué contestó `picture-by-picture(page)` (el master que pide la propia página antes del midroll).
     `clean` → hay fuente a 360p y el corte debería salir `swapped` con `picture-by-picture@360p` en la cadena en vez
     de `blanked`; mirar entonces si lleva audio y cómo queda el cambio 1080p → 360p → 1080p. `ads` → no queda fuente
     conocida, **se quita `picture-by-picture` de la cadena** y toca T4. La primera medida ya salió `ads` (pasada de
     Playwright del 5, reventxz 12:03Z, sin sesión): la esperanza es poca.

T3. **La 1.0.13 está en `main` sin publicar** (versión y entrada del changelog puestas; ni tag ni release). No se
   publicó porque el arreglo del final del corte solo está visto en tests, en la reproducción con playlists grabadas y
   en una pasada de Playwright sin sesión, y `picture-by-picture` es una hipótesis. Con T2 en verde:
   `node scripts/publish.mjs <PAT>`. **Si llega el lunes antes**, la Action publicará la 1.0.14 con las listas y con
   todo esto dentro; la entrada de la 1.0.13 se queda en el changelog aunque no exista esa release.

T4. **Qué enseñar durante el pod si no hay fuente limpia** (decisión de Fran, sin tomar): hoy es la última imagen
   congelada con el spinner de Twitch 80-150 s. Alternativas: un aviso encima del player que diga que es un corte de
   anuncios y cuánto queda (cambio visual: se le enseña en local antes de subirlo), o dejar pasar el anuncio. Solo
   tiene sentido plantearlo cuando T2 diga qué hace `picture-by-picture`.

T5. **La espera a los tokens de la 1.0.4 sigue sin verse en vivo** (`awaitBackupMasters`, `no backup master yet:
   waited N ms`): necesita un preroll cuya primera playlist llegue antes que cualquier master de respaldo. La otra
   mitad sí se vio el 2026-12-04 (teshrak 10:27Z): los seis tipos con anuncio en el primer poll, `passed=1`, el
   player frío recibió la playlist con el anuncio en vez de blancos y arrancó solo a los 28 s, sin negro indefinido y
   sin reinicio; no arrancó en `autoplay` porque desde diciembre también viene con anuncio.

**Cerrados el 2026-12-05 con registros que ya estaban en la carpeta:** la recarga de la 1.0.8 y su primer midroll en
la pestaña de Fran (el 27 de noviembre, ya con la 1.0.11: once midrolls de teshrak y tres de esportmaniacos, todos
`swapped`, `pageRebased live` de −1 a −3 al final, 0 reinicios y 0 parones), y el recorte por encima de 8 MB (el
registro de las 12:33Z del 4 de diciembre: 8,00 MB, nueve cortes anteriores con `playlists: []` y
`playlistsTrimmed: 80`, el último con sus 80, `worker.recent` 36, 900 muestras, 2.000 eventos).

## Pendiente desde el 2026-11-24

0c. **Anuncios en YouTube en la cuenta de Fran el 2026-11-24, sin registro que los explique.** Lo dijo esa tarde ("me han
   salido anuncios en youtube hoy"). Lo que se descartó esa sesión: las reglas de YouTube del Base vivo de AdGuard no
   habían cambiado desde el 23 (2.5.6.60 → .84 es solo el número; `npm run vendor` no trajo nada de YouTube), las reglas
   de red (`/pagead/`, `/player/ad_break`) están en el `ruleset_2` de `dist/`, la extensión estaba activa en su Chrome
   (Secure Preferences, sin `disable_reasons`), `disabledSites` era solo `["getfran.dev"]`, Chrome seguía en la 157 del
   17, y `npm run verify -- youtube` salió limpio dos veces (sin cuenta: `adPlacements` ausente en dos vídeos, 32 reglas,
   4/4 anti-popup). Ni AdGuard ni uBO tenían una oleada abierta (el hilo de uBO sin comentarios desde el 21; en el de
   AdGuard #247932 entran quejas sueltas de YouTube desde el 23 sin diagnóstico). Así que es algo de la cuenta: ese día se
   añadió al registro el motivo **`ad-shown`** (`src/youtube/record.js`: 2 s de `ad-showing` o de UI de anuncio en el
   player; guarda `playingId` frente a `videoId`, la `src` del vídeo, la UI visible, `adBreakHeartbeatParams`/`sabr`/
   `formats` de cada `/player` tal como llegó, y los experiment flags de ads/SSAP/SABR/enforcement). **(Fran)** recargar
   la extensión en `chrome://extensions` (el `dist/` ya lleva el registro) y, cuando vuelva a ver un anuncio, decir la hora.
   Se cierra leyendo `Descargas\AdBlock\youtube-<fecha>-ad-shown.json`: si el `/player` del servidor trae
   `adPlacements`/`adSlots` y el player también → fallan las reglas (lo primero, `rules.failed` y si las 32 aplican); si
   el servidor los trae y el player no, pero `playingId` cambia → anuncio client-side que la poda no cubre; si
   `playingId` no cambia y el servidor no trae `adPlacements` → anuncio cosido en el stream (SSAP), que ninguna lista
   quita hoy. Si lo que vio eran banners y no vídeo, el registro no salta: preguntarle qué vio.
   **Segunda vuelta esa misma tarde:** Fran precisó "justo antes del vídeo y banners en la página, midrolls no", que
   es la pinta de que no corre ningún script nuestro (los banners los quitan la cosmética y la poda de `/next`; un
   anuncio cosido no los trae). En su perfil estaba todo en orden (`withholding_permissions: false`, `<all_urls>`, los 8
   rulesets con `ignore_ruleset: false`, 175.343 reglas asignadas del fondo común, los cuatro `_dc_*` registrados con
   solo getfran.dev excluido, extensión recargada a las 19:33), pero **el historial de Chrome no tiene ninguna visita a
   `/watch` ese día en ventana normal** (la última, el sábado 21 a las 23:01; Edge sin uso desde junio de 2025) y la
   extensión **no tiene permiso en incógnito** (`incognito` ausente en Secure Preferences; uBO Lite y ABP instalados pero
   desactivados). Hipótesis pendiente de su respuesta: ventana de incógnito u otro dispositivo. Si es incógnito, es un
   toggle suyo en `chrome://extensions` ("Permitir en modo incógnito"), no un bug; el registro `ad-shown` tampoco
   saltaría ahí. Cómo se miró: `Secure Preferences` → `extensions.settings.<id>`, `Extension Scripts/*.log` (LevelDB,
   `grep -a`), y el `History` copiado a Temp (SQLite; con Python hay que darle la ruta Windows, `/tmp/...` crea una base
   vacía y da "no such table").
   **Tercera vuelta: "fue en el PC del trabajo, que es un Ubuntu".** O sea, la copia de la release (zip cargado
   descomprimido), no el `dist/` de aquí. El zip de la 1.0.11 bajado de GitHub pasa `smoke` (8 rulesets, 3 content
   scripts, sin diagnóstico) y `ADBLOCK_DIST=<zip> npm run verify -- youtube` (opción añadida ese día): `adPlacements`
   ausente en dos vídeos, sin UI de anuncio, 25 s reproduciendo. Así que la release vale y lo que falla en el trabajo es
   la instalación: versión vieja (el badge `NEW` solo avisa, actualizar es bajar el zip, descomprimir encima y
   recargar), extensión desactivada, o una política de Chrome de la empresa que bloquee extensiones sin empaquetar.
   Pendiente de que Fran diga qué versión marca allí el popup. Se cierra cuando en el PC del trabajo esté la última
   release y YouTube vuelva sin anuncios; si con la última sigue igual, es la política o el Chrome de allí, y la
   prueba es `chrome://policy` y `chrome://extensions` (¿aparece y está activa?).

