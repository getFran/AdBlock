---
name: pendientes
description: Lo que quedó sin verificar o sin documentar al cerrar una sesión; se lee al abrir y se tacha al resolverse. Actualizado el 2026-12-05 por la noche (Twitch: sesiones como app de Twitch a medias en la rama app-sessions, T0; la 1.0.13 con la grabación del directo, sin publicar; una pregunta abierta sobre los VOD de suscriptores; YouTube en el PC del trabajo).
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

T0. **Tiempo real durante el corte: a medias, en la rama `app-sessions`** (memoria
   `twitch-sesiones-como-app-de-twitch`). Fran, el 5 por la tarde, ante la elección entre repetir 10-16 s o esperar
   12: *"por preferir quiero que el directo continue a tiempo real y sin cortes"*. Las sesiones pedidas como las apps de
   Twitch lo dan fuera de la extensión (limpias en cinco pods reales) y **dentro de la extensión volvieron con anuncio
   4 de 4**; la causa no está encontrada. Fran apagó el PC (*"en otro momento seguimos"*) con dos pruebas esperando
   al midroll de las 18:03Z: la sonda de la ventana de entrada y la sesión mantenida viva. Retomar por ahí, en la
   rama; **no fusionar a `main` sin un `app:android=clean` dentro de la extensión en un pod real**. Mientras tanto
   lo que hay en `main` es la grabación (se repiten 10-16 s al entrar): no ha elegido entre repetir y esperar, y no
   hace falta que elija si esto sale.

T1. **(Fran) Recargar la extensión en `chrome://extensions`** (el `dist/` lleva el build de la tarde del 2026-12-05,
   con la grabación del directo) y F5 en las pestañas de Twitch abiertas. Se cierra cuando el popup diga **1.0.13**.

T2. **La grabación del directo en la pestaña de Fran** (memoria `twitch-la-grabacion-del-directo-como-fuente`). Está
   vista en tres midrolls reales y diez cortes falsos, **todos en Playwright sin sesión, a 720p60 y con pods de 1-2
   anuncios**. Falta lo suyo: con cuenta, a 1080p60 (segmentos de ~10 MB) y en pods de 4 a 7 anuncios (85-200 s). Cada
   corte que sirve la grabación deja registro. En `npm run records -- --since=2026-12-05`:
   - **bien**: `recording=N` igual a `polls`, `blanked=0`, `vodUsed` con `exact: true` y `again` de 10-16, `vodExit`
     con `corrected` pequeño, `pageRebased live` al final, y en las muestras ni `paused` ni `ready<3` más allá de 1-2 s
     en la entrada, la misma anchura todo el corte salvo un segmento a 480p al entrar con calidad automática;
   - **mal y qué mirar**: `paused` largo en la entrada (¿el player no reprodujo el primer segmento? `buf` en las
     muestras), `PlayerRecoverableError` (`Outside live window` = el fechado), parones cada 10 s (el colchón se acabó:
     `buf`), `vodStale`/`vodBehind`, o un salto al volver (`vodExit`). Reproducir con
     `node test/twitch-recording.mjs --twitch=<canal> --pin=1080p60`.
   Se cierra con cinco cortes buenos en al menos dos canales; entonces se quita `recording N` de `breakFlaws`
   (`src/twitch/page.js`) para que deje de caer un registro por corte.

T3. **La 1.0.13 está en `main` sin publicar** (versión y changelog puestos; ni tag ni release). Lleva la grabación del
   directo activa también en el build de release. Con T2 en verde: `node scripts/publish.mjs <PAT>`. **Si llega el
   lunes antes**, la Action publicará la 1.0.14 con las listas y con todo esto dentro (ya pasó con la 1.0.3); si en
   los cortes de Fran del fin de semana va peor que antes, se avisa y se apaga antes del lunes (un `return null` al
   principio de `serveVod`).

T4. **Los canales sin grabación siguen congelándose en el pod.** Dos casos: (a) el canal no archiva sus directos
   (zeling): no hay nada que hacer con esta fuente; (b) el VOD es de suscriptores (esportmaniacos: usher 403). Para
   (b) la ruta de CloudFront sale de `video.seekPreviewsURL` sin token. **Pregunta pendiente a Fran, cerrada (sí/no):**
   ¿quiere que la extensión use esa ruta en los canales que restringen sus VOD? No se añade sin su sí. Para lo que ve
   durante un pod sin fuente ya decidió: *"no quiero el aviso durante el corte"* (2026-12-05).

T5. **`picture-by-picture` en la cadena**: `ads` en 4 de 4 midrolls reales sin sesión. Con la grabación delante solo
   se llega a él en canales sin grabación. Leer `verdicts` en los cortes de Fran de esos canales: si también sale
   `ads`, se quita (tipo, master de la página guardado, test y la línea del `CLAUDE.md`).

T6. **La entrada cuesta 10-16 s de contenido repetido**, y es lo que hay con segmentos de 10 s (sin repetir serían
   ~12 s de imagen parada: medido el 14:03Z). Si a Fran le molesta la repetición, la alternativa exacta es recortar el
   primer segmento en el hook de `fetch` del worker (TS por paquetes, fMP4 por `moof`) y aceptar el parón; no
   hacerlo sin que lo pida.

T7. **La espera a los tokens de la 1.0.4 sigue sin verse en vivo** (`awaitBackupMasters`, `no backup master yet:
   waited N ms`): necesita un preroll cuya primera playlist llegue antes que cualquier master de respaldo. La otra
   mitad sí se vio el 2026-12-04 (teshrak 10:27Z): los seis tipos con anuncio en el primer poll, `passed=1`, el
   player frío recibió la playlist con el anuncio en vez de blancos y arrancó solo a los 28 s. **Un preroll no usa la
   grabación** (el player frío no tiene contenido entregado desde el que entrar): sigue siendo ese caso.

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

