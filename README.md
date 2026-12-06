# 🐟 FISHAO Tracker – Wiki, Encyklopedie ryb, Fish Market & Kluby

🌐 **Živá aplikace:** [https://fishao-tracker.cz/](https://fishao-tracker.cz/) ([EN](https://fishao-tracker.cz/en/) • [PL](https://fishao-tracker.cz/pl/) • [NL](https://fishao-tracker.cz/nl/) • [RO](https://fishao-tracker.cz/ro/) • [TR](https://fishao-tracker.cz/tr/) • [Katalog 615 ryb](https://fishao-tracker.cz/ryby/))

**FISHAO Tracker** je moderní webová aplikace a interaktivní wiki/encyklopedie pro hráče rybářské hry FISHAO. Poskytuje přehled všech 615 ryb ve hře, klubových cílů, sledování osobních úlovků (včetně zářivých/shiny variant), denně synchronizovaný Fish Market ceník a komunitní přehled ryb za domem.

---

## ✨ Přehled funkcí

- **Kompletní databáze**: 80 klubových ryb a všech 615 herních druhů s detailními informacemi (návnady, pruty, lokace, časy, rozměry).
- **Živý čas lovu**: Automatická detekce lokálního časového pásma uživatele s možností přepnutí na herní UTC čas a indikátorem „BERE TEĎ“.
- **Pokročilé vyhledávání a filtry**: Rychlé filtrování podle názvu, prostředí, vzácnosti, minimálního levelu a velikostního rozpětí (vhodné pro plnění misí).
- **Doporučení nejvýhodnější návnady & řazení dle šance**: Automatický výpočet konkurence ostatních ryb v dané lokaci/podoblasti (včetně zohlednění odchovaných ryb za domem) se započtením vzácnosti (`1★–5★` a `rarity_factor`), procentuálního podílu při záběru přímo v tabulce, rychlého přepínače **🎯 Nejvyšší šance** a podrobného rozboru konkurentů v detailu ryby.
- **Nástroje pro aktivní hráče**: **Plánovač lovu („Co teď lovit?“)** doporučující TOP 3 místa a návnady pro nejbližší hodinu (chybějící / zářivé ryby) a **Kalkulačka zisku** počítající očekávaný výdělek v FB na jedno nahození.
- **Osobní sbírka úlovků, Košík & Turnaj Moray**: Možnost označovat chycené ryby a zářivé (shiny) varianty, skládat si vlastní **Košík / Plán lovu**, sledovat postup v **Turnaji Moray** (18 ryb, oddělený lokální a cloudový stav) a exportovat tabulku do PNG snímku.
- **Průvodce (Money Tree, Vlasec, Obchod, Dekorace & Fosilie)**: Kalkulačka nákladů a návratnosti Money Tree (20 úrovní), tabulka vlasce, katalog herního obchodu (včetně ceny za nahození u návnad) a sledování vlastněných dekorací do domu a fosilních sbírek se součtem zbývajících nákladů.
- **Denní úkol Herba**: Automaticky denně synchronizovaný přehled dnešního úkolu Herba (lokace, ryba, návnada, počet, odměna v listech).
- **Klubový postup**: Nastavení bodů klubu s vizuálním odlišením odemčených ryb a odpočtem bodů do dalších milníků.
- **Tržní ceny**: Evidence a přehled prodejních cen ryb na trhu včetně historie a statistik (v neděli zavřeno).
- **Komunita & Ryby Za domem**: Přehled všech hráčů, jejich klubů a úlovků. Možnost nastavit své odchované ryby za domem a zpětné zjištění, kteří hráči mají danou rybu k dispozici.
- **Soukromý chat mezi hráči (1-on-1)**: Bezpečné zprávy mezi přihlášenými hráči na principu schválení žádosti (Double Opt-In), vyhledávání hráčů přímo v chatu, pouze prostý text do 300 znaků bez odkazů a příloh, 14denní automatická retence zpráv přes GitHub Actions a systém hlášení a moderace (Notice & Action).
- **Hybridní úložiště**: Plně funkční lokálně v prohlížeči (`localStorage`) s volitelnou synchronizací v reálném čase přes Firebase (Google přihlášení).

---

## 📁 Struktura projektu

```text
fishao/
├── index.html          # Uživatelské rozhraní aplikace
├── sw.js               # Service Worker (offline podpora a cacheování bundlů/obrázků)
├── site.webmanifest    # PWA manifest (instalovatelná webová aplikace)
├── style.css           # Hlavní rozcestník stylů (@import svazek)
├── css/                # Modulární kaskádové styly (CSS)
│   ├── base.css        # CSS proměnné, --z-* vrstvy, a11y fokus, typografie a kontejner
│   ├── header.css      # Hlavička, logo, časovač, přepínače a uživatelský profil
│   ├── nav.css         # Hlavní navigace (záložky) a lišty akcí pro jednotlivé pohledy
│   ├── filters.css     # Vyhledávací a filtrační panel, posuvníky velikostí
│   ├── table.css       # Tabulka ryb, odznaky, ceny, košík a tlačítka úlovků
│   ├── clubs.css       # Klubová sekce, statistiky, milníky a seznam členů
│   ├── players.css     # Komunita hráčů, karty uživatelů a dvorek (za domem)
│   ├── modals.css      # Modální okna (detail ryby, ceny, hromadný import, profil, toast)
│   ├── chat.css        # Soukromý 1-on-1 chat, vyhledávání hráčů a moderace
│   ├── locations-calendar.css # Přehled lokací a sezónní kalendář ryb
│   ├── guide.css       # Průvodce (Money Tree, vlasec, herní obchod, dekorace a fosilie)
│   ├── tools.css       # Nástroje pro aktivní hráče (Plánovač lovu a Kalkulačka zisku)
│   └── responsive.css  # Responzivní pravidla pro mobilní a tabletová zobrazení
├── js/                 # Modulární aplikační logika
│   ├── state.js        # Globální stav, Bait Advisor engine, lokalizační a datumové pomocné funkce
│   ├── firestore-tx.js # Obecné Firestore transakční pomocníky (bez znalosti kolekcí)
│   ├── table.js        # Vykreslování tabulky ryb, časové kalkulace a správa úlovků
│   ├── basket.js       # Košík / Plán lovu a rychlý výběr ryb
│   ├── snapshot-utils.js # Sdílené canvas/PNG exportní pomocníky
│   ├── table-snapshot.js # Lokalizovaný PNG snímek tabulky ryb
│   ├── clubs.js        # Reálná synchronizace klubu, správa členů, milníky a FC odemykání
│   ├── market.js       # Fish Market 4-shardové ceny, deduplikace, transakce a hromadný import
│   ├── filters.js      # Filtrování (hledání, lokace, konkrétní místa, čas, velikosti, řazení)
│   ├── auth.js         # Firebase autentizace a GDPR-compliant synchronizace profilu
│   ├── players.js      # Sharded adresář komunity, ryby za domem, profil a reverzní vyhledávání
│   ├── chat.js         # Soukromý 1-on-1 chat mezi hráči, žádosti, blokace a moderace
│   ├── locations.js    # Přehled lokací a odemykání podle úrovně hráče
│   ├── calendar.js     # Sezónní kalendář ryb
│   ├── guide.js        # Průvodce (Money Tree, Fishing Line, Obchod, Dekorace & Fosilie tracker)
│   ├── reminders.js    # Herní upomínky (localStorage + privátní Firestore)
│   ├── herb.js         # Denní úkol Herba (synchronizováno denně z Firestore)
│   ├── tools.js        # Nástroje pro aktivní hráče (Plánovač lovu, Kalkulačka zisku, brána přístupu)
│   └── main.js         # Přepínání pohledů, hodiny, překlady, focus-trap, window.fishaoApp a start
├── firebase-config.js  # Konfigurace Firebase projektu
├── firestore.rules     # Bezpečnostní pravidla pro Firestore databázi
├── tests/              # Automatizované unit testy (Node built-in node:test)
│   └── core.test.mjs   # Testy i18n, Fish Market shardů, Bait Advisoru, chatu a routingu
├── docs/               # Dokumentace a poznámky (např. fishao_urls.md)
├── scripts/            # Pomocné, buildovací a automatizační skripty
│   ├── build_dist.py   # Produkční bundler (esbuild), pre-render 6 jazyků, wiki a sitemap.xml
│   ├── build_data.py   # Nástroj pro generování dat ryb z herních zdrojů
│   ├── build_i18n.py   # Nástroj pro generování překladů ryb z data/raw/lang_*.json
│   ├── sync-market-prices.mjs # Denní synchronizace cen ryb do 4 shardů Firestore
│   ├── sync-herb.mjs   # Denní synchronizace úkolu Herba do Firestore
│   ├── cleanup-chat.mjs # Denní úklid zpráv starších 14 dnů a osiřelých chatů (GitHub Actions)
│   ├── delete-market-day.mjs # Admin nástroj pro bezpečné smazání jednoho dne Fish Marketu
│   ├── purge-rare-fish-prices.mjs # Admin nástroj pro čištění cen vzácných ryb
│   └── analyze-activity.mjs # Analytický skript aktivity
├── data/
│   ├── raw/            # Surová herní JSON data (fish.json, lang_*.json, shop, dekorace)
│   ├── i18n.js         # Jádro lokalizace (CS / EN / PL / NL / RO / TR, fallbacky, plurály)
│   ├── i18n/           # Modulární jazykové slovníky
│   │   ├── ui_cs.js    # České texty uživatelského rozhraní
│   │   ├── ui_en.js    # Anglické texty uživatelského rozhraní
│   │   ├── ui_pl.js    # Polské texty uživatelského rozhraní
│   │   ├── ui_nl.js    # Nizozemské texty uživatelského rozhraní
│   │   ├── ui_ro.js    # Rumunské texty uživatelského rozhraní
│   │   ├── ui_tr.js    # Turecké texty uživatelského rozhraní
│   │   ├── taxonomies.js # Překlady návnad, vod, lokací, měst, shopu a ovoce (6 jazyků)
│   │   └── fish_names.js # Překlady 615 názvů ryb (CS / EN / PL / NL / RO / TR)
│   ├── fishes.js       # Databáze 615 herních a 80 klubových ryb
│   └── estimated_prices.js # Odhadované cenové rozsahy ryb
└── images/             # Ikony a náhledy ryb, návnad a herního obchodu
```

---

## 🛠️ Použité technologie

- **Frontend**: HTML5, Moderní CSS3 (Flexbox/Grid, CSS proměnné), Vanilla JavaScript (ES6+ modularita), PWA (`sw.js` + `site.webmanifest`)
- **Backend & Auth**: Google Firebase (Authentication & Cloud Firestore)
- **Build, Testy & Automatizace**: Python 3 (`scripts/build_dist.py`), `esbuild`, Node.js (`node:test`), GitHub Actions
