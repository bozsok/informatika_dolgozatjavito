# Informatika dolgozatjavító (5–8. évfolyam)

Helyi, internetkapcsolat nélkül működő böngészős alkalmazás általános iskolai (5., 6., 7. és 8. osztályos) informatika **Mappa- és fájlkezelés (`.zip`)**, **PowerPoint (`.pptx`)**, **Jegyzettömb (`.txt`)**, **Word (`.docx`)** és **Excel (`.xlsx`)** dolgozatok automatikus kiértékeléséhez, kézi tanári finomhangolásához, etalon anyagok kezeléséhez és magyarázó HTML-riportok készítéséhez.

## Főbb jellemzők

* **16 beépített dolgozat** 4 évfolyamra, külső JSON szabályzatokkal (`src/rubrics/`):
  * **5. évfolyam (Fájlkezelés és PowerPoint – alapértelmezett fül)**:
    * **01 – Mappa- és fájlkezelés (`.zip`)** – 32 atomi tétel, 32 pont (`.txt` szöveg- és BMP→PNG rajz-előnézettel, 1-kattintásos tanári jóváhagyással)
    * **02 – PowerPoint 1. gyakorlat (`.pptx`)** – 22 atomi tétel, 23 pont
    * **03 – PowerPoint 2. gyakorlat (`.pptx`)** – 45 atomi tétel, 46 pont
    * **Témazáró – A szabadság madarai (`.pptx`)** – 61 atomi tétel, 62 pont
  * **6. évfolyam (Jegyzettömb és Word)**:
    * **01 – Jegyzettömb (`.txt`)** – 17 pont
    * **02 – Betű- és bekezdésformázás (`.docx`)** – 64 pont
    * **03 – Csillagászszakkör (`.docx`)** – 28 pont
    * **Témazáró – Lúdas Patika (`.docx`)** – 72 pont
  * **7. évfolyam (Word)**:
    * **01 – Word ismétlés (`.docx`)** – 46 pont
    * **02 – Táblázatok (`.docx`)** – 46 pont
    * **03 – Táblázatok, tabulátorok (`.docx`)** – 52 pont
    * **Témazáró – Naprendszer (`.docx`)** – 107 pont
  * **8. évfolyam (Excel)**:
    * **01 – Árösszehasonlítás (`.xlsx`)** – 122 pont
    * **02 – Ki mit tud (`.xlsx`)** – 164 pont
    * **03 – Szállodai nyilvántartás (`.xlsx`)** – 143 pont
    * **Témazáró dolgozat (`.xlsx`)** – 254 pont
* **Dolgozat anyagai (Etalon) ablak**: minden dolgozathoz 4 fülön elérhető a másolható *Feladatkiírás*, az élőben generált *Megoldókulcs* (százalékos ponthatárokkal), a letölthető *Minta / Fájlok* (a PowerPoint minták a kötelező elvárt fájlnéven töltődnek le), valamint a dolgozat-specifikus *Pontozási elvek*.
* **Osztálynévsor alapú munkafolyamat**: évfolyamfülek (`5–8. évfolyam`) és osztályválasztó (`5.a–8.c` vagy saját osztályok), névre kattintós fájltallózás, automatikus lezárás kiértékelés után és megerősítéshez kötött *Újraolvasás* felülbírálás.
* **5/01 ZIP leadás és tanári tartalmi jóváhagyás**: a tanulók a saját mappájukból együtt tömörítik `.zip` fájlba az `Informatika`, a `Billentyűzet` (üresen is) és az `Egér` mappát (a Windows Intéző CP852 ékezetes fájlneveit a motor automatikusan kezeli). A 9 tartalmi tétel (`.txt` fogalmak és Paint rajzok) előzetes állapotban jelenik meg, amíg a tanár el nem fogadja vagy el nem utasítja őket.
* **PowerPoint diánkénti előnézet (opcionális, Windows COM)**: telepített Microsoft PowerPoint esetén a szerver makrótiltással (`AutomationSecurity = 3`), csak olvasható módban, sorbaállítva exportálja a diák előnézetét (max. 1,5 MB / bemutató), amely a részletezőben és a HTML-riportban is nagyítható (lightbox). Telepített PowerPoint nélküli gépen a pontozás teljes értékűen lefut, és a felületen valamint a riportban tájékoztató csík jelzi az előnézet hiányát. (Az előnézet `SKIP_PPTX_PREVIEW=1` környezeti változóval tudatosan is kikapcsolható.)
* **KRÉTA tanulóexport import**: a KRÉTA `tanulokexport.xlsx` fájljából (A és G oszlop, `5–8. évfolyam` alapértelmezett vagy évfolyamonkénti szűrővel) egy kattintással létrehozhatók az osztálynévsorok.
* **Automatikus munkamenet-mentés és tanévválasztó**: minden javítási állapot és kézi pontmódosítás atomikusan elmentődik a `data/sessions/` mappába, **tanév, osztály és dolgozat** szerint elkülönítve (`<tanév>__<osztályId>__<dolgozatId>.json`).
* **Önálló HTML- és ZIP-riportok**:
  * **Tanulói riport (`.html`)**: hibaszűrővel, magyar nyelvű indoklással, beágyazott `.txt`/PNG/PowerPoint dia-előnézetekkel és offline képnagyítóval.
  * **Tanári összesítő (`.html`)**: osztálystatisztika, jegyeloszlás, ABC-sorrendű táblázat (előzetes állapot jelölésével), feladatonkénti osztály-elemzés és egykattintásos *Nyomtatás / Mentés PDF-ként* gomb.
  * **ZIP export (`.zip`)**: az osztály összes tanulói riportja + tanári összesítő egy csomagban.
* **Hordozható működés**: a `runtime\node.exe` fájlnak köszönhetően telepítés és rendszergazdai jog nélkül fut (korábbi kiadáson igazolt környezet: **Windows 10 Pro, 22H2, 19045.6466**, pendrive-os indítás).

## Indítás

1. Kattints duplán az `inditas.bat` fájlra.
2. A program elindítja a helyi szervert a `http://localhost:3500` címen és automatikusan megnyitja a böngészőt.
3. A leállításhoz zárd be a parancssori ablakot.

## Frissítés korábbi (6–8. évfolyamos) telepítésről (`5-I04`)

Ha egy már belakott, korábbi `data/classes.json` fájllal rendelkező példányt frissítesz az újabb kiadásra:
1. A régi `data/classes.json` automatikusan az utolsó módosítási dátuma szerinti tanévhez kerül átmentésre (`data/classes__<tanév>.json`), így a meglévő `6.a–8.c` osztályok, tanulóazonosítók és mentett munkamenetek változatlanul megmaradnak.
2. Az 5. évfolyamos osztályok hozzáadásához (vagy egy új tanév névsorának betöltéséhez) válaszd ki a felső sávban a kívánt tanévet, nyisd meg a **2. lépés → Osztályok szerkesztése / KRÉTA import** ablakot, válaszd a **„Csak 5. évfolyam”** (vagy új tanévnél az **„5–8. évfolyam”**) szűrőt, és töltsd be a `tanulokexport.xlsx` fájlt.

## Hordozhatóság (pendrive)

A futáshoz szükséges fájlok és mappák:
`inditas.bat`, `server.js`, `package.json`, `runtime\`, `node_modules\`, `src\`, `public\`, `data\`.

A `Source\` mappa (amely a teljes iskolai KRÉTA exportot és a nyers forrásanyagokat tartalmazza) **nem szükséges** a futáshoz, és adatvédelmi okból érdemes kihagyni a pendrive-ról.

## Adatkezelés, adatmentés és visszaállítás (éles használati rend)

* **Tárolt és exportált tanulói adatok (`5-I08`)**: a `data/sessions/` munkamenetfájlok és a generált `.html`/`.zip` riportok a pontszámokon és tanulóneveken túl az 5. évfolyamos dolgozatoknál **beágyazott `.txt` fogalmi válaszrészleteket, tömörített Paint rajz-előnézeteket és PowerPoint dia-előnézeteket** is tartalmazhatnak. A teljes osztályos `.zip` csomag kizárólag tanári tárolásra szolgál; a diákok/szülők részére mindig csak a saját egyéni `.html` riportjukat add ki.
* A program sérült vagy hibás szerkezetű JSON-fájl észlelésekor `.corrupt.<időbélyeg>.bak` másolatot készít — ez **a sérült fájl másolata** hibaelemzéshez, nem ép biztonsági mentés.
* Éles használatban minden javítási alkalom után (rendszeresen) készíts külön másolatot az utolsó ép `data\` mappáról (`data\classes__<tanév>.json`, valamint a korábbi verzióból megmaradt `data\classes.json` és a `data\sessions\` mappa) az iskola kijelölt, biztonságos tárolójára.
* Sérülés esetén a szerver leállítása után az utolsó ép mentésből másold vissza az érintett fájlt a `data\` mappába, majd indítsd újra az alkalmazást.
