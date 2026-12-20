# Godkjenning av systemoppdateringer

Implementert for hubpakke 1.36.39 og tilhørende skyendring. Må publiseres på både sky og hub før flyten er aktiv; eldre hubversjoner har ikke sperren.

## Arbeidsflyt

1. Åpne `/admin/updates` med en portaladministratorkonto.
2. Core-, OS- og Supervisor-versjoner rapporteres av tilknyttede huber omtrent hvert minutt. En versjon kan også registreres manuelt før den dukker opp på hubene.
3. Test versjonen på en testhub via Home Assistant. Noter testresultatene på versjonskortet.
4. Velg «Godkjenn for kunder» og bekreft. Godkjenningen gjelder nøyaktig komponent og versjonsstreng.
5. Godkjenningen kan trekkes tilbake. Dette stopper nye installasjonsforespørsler, men avbryter ikke pågående oppdateringer og nedgraderer ikke installerte huber.

## Avgrensning og drift

- Gjelder HA Core, Home Assistant OS og Supervisor i SMARTis systemoppdateringsliste. SMARTi-appen selv, tillegg og enhetsfastvare omfattes ikke.
- Direkte HA-administrasjon, HA-automasjoner og HAs egen automatikk omfattes ikke av denne sperren. Kontroller derfor automatisk oppdatering i HA ved klargjøring av kundehuber.
- Alle nye kandidater er ugodkjente. Rapportering fra en hub kan verken godkjenne eller trekke tilbake en versjon.
- Godkjenningslisten hentes over HTTPS. Lokal liste har kort levetid (60 sekunder mellom oppslag, maksimalt 120 sekunder gyldighet). Installasjon gjør alltid et nytt oppslag. Nettfeil, ugyldig svar eller manglende skytjeneste blokkerer systemoppdateringer.
- Installasjon krever fortsatt at versjonen er den HA rapporterer som tilgjengelig. Core og OS støtter versjonsvalg; godkjent versjon sendes eksplisitt når HA støtter dette. Supervisor tilbyr bare installasjon av gjeldende nyeste versjon, og kontrolleres derfor mot fersk HA-status før forespørselen.
- Portaladministrasjon og godkjenning krever serverkontrollert rolle og CSRF. Hver beslutning logges i `admin_audit`. Historikk og notater lagres i skyens SQLite-tabell `system_releases`.
- Publiser skyendringen først, test/registrer/godkjenn ønskede versjoner, og distribuer deretter hubpakken. Ingen versjoner blir automatisk godkjent ved migrering.

Identifikasjon bygger på hassio-registerets stabile `unique_id` og integrasjonens systemtittel som reserve. Se Home Assistants kildekode: `homeassistant/components/hassio/entity.py` og `update.py`.

## Installerte versjoner (1.36.40)

Admin → Huber viser installerte versjoner på hvert hubkort og i detaljvisningen, med rapporteringstid. Admin → Oppdateringer brukes til å godkjenne nye versjoner. Huben sender et øyeblikksbilde fra HAs update-entiteter hvert minutt, også når ingen oppdatering er tilgjengelig. Komponenter uten rapportert installert versjon vises som «Ikke rapportert», og rapporter eldre enn fem minutter merkes. SMARTi-appversjon rapporteres når HA eksponerer appens update-entitet med tittelen SMARTi. Opplysningene er kun tilgjengelige for portaladministratorer. Krever ny skyversjon og hubpakke 1.36.40.

## Z-Wave JS ved systemoppdateringer (1.36.178)

På en hub med Supervisor sjekker SMARTi den aktive Z-Wave-integrasjonen i den periodiske kontrollen, ved «Se etter oppdateringer» og før en godkjent systeminstallasjon. Å hente oppdateringslisten med GET installerer ingenting.

- En lastet integrasjon har allerede forhandlet frem en protokoll med kjørende Core. Ved en kjent ny Core-versjon sammenlignes serverversjonen fra `zwave_js/network_status` med kravene i `backend/app/zwave_updates.py`. En mulig fremtidig konflikt vises før bekreftelse. Først ved installasjon av Core oppdateres en ellers kompatibel radio.
- Ved en eksplisitt versjonsfeil under oppstart leses bindingen for riktig konfigurasjonsoppføring lokalt. SMARTi leser versjonsmeldingen fra den faste interne adressen og sammenligner protokollgrensene. Bare en for gammel lokal server utløser oppdatering. En frakoblet radio, deaktivert integrasjon eller en nyere utgave i katalogen alene utløser ingen endring.
- Støttede apper er Z-Wave JS (`core_zwave_js`) og Z-Wave JS UI (`a0d7b954_zwavejs2mqtt`) på de interne Supervisor-adressene. Eksterne servere må oppdateres av eieren. SMARTi endrer ikke radiofastvare, nøkler eller innstillinger.
- Supervisor må tilby en nyere tilgjengelig versjon. SMARTi ber om sikkerhetskopi før oppdatering. Pågående paring, tilbakestilling og eksisterende oppdateringsjobber respekteres. En uavklart installasjon gjentas ikke automatisk for samme versjon.
- Ved en avhengighet venter SMARTi i inntil tre minutter på installert appversjon, aktiv integrasjon og tilkoblet server. Deretter sjekkes godkjenning og installasjonskandidat på nytt. Ved avbrudd må administrator kontrollere status og eventuelt starte systemoppdateringen igjen. SMARTi fortsetter å sjekke radioen etter omstart.

Ved testing av nye Core-serier må tabellen oppdateres fra den aktuelle [Core-integrasjonens avhengighet](https://github.com/home-assistant/core/blob/2026.12.3/homeassistant/components/zwave_js/manifest.json), [klientens protokollkrav](https://github.com/home-assistant-libs/zwave-js-server-python/blob/0.75.0/zwave_js_server/const/__init__.py) og [serverens støttede protokoller](https://github.com/zwave-js/zwave-js-server/blob/3.12.0/src/lib/const.ts). Kontroller også [offisiell app](https://github.com/home-assistant/addons/blob/master/zwave_js/CHANGELOG.md) og [Z-Wave JS UI](https://github.com/hassio-addons/app-zwave-js-ui/releases). For en ny serie uten kjent grense kan SMARTi først fastslå et nytt krav når kjørende Core rapporterer det. Den vanlige godkjenningsflyten for Core gjelder fortsatt.
