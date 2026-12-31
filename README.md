# Informatika dolgozatjavító (6–8. évfolyam)

Helyi, internetkapcsolat nélkül működő böngészős alkalmazás általános iskolai (6., 7. és 8. osztályos) informatika **Jegyzettömb (`.txt`)**, **Word (`.docx`)** és **Excel (`.xlsx`)** dolgozatok automatikus kiértékeléséhez, kézi tanári finomhangolásához, etalon anyagok kezeléséhez és magyarázó HTML-riportok készítéséhez.

## Főbb jellemzők

* **12 beépített dolgozat** 3 évfolyamra, külső JSON szabályzatokkal (`src/rubrics/`):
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
* **Dolgozat anyagai (Etalon) ablak**: minden dolgozathoz 4 fülön elérhető a másolható *Feladatkiírás*, az élőben generált *Megoldókulcs* (százalékos ponthatárokkal), a letölthető *Minta / Fájlok*, valamint a dolgozat-specifikus *Pontozási elvek* (`0 p` és levonási feltételekkel).
* **Osztálynévsor alapú munkafolyamat**: évfolyamfülek és osztályválasztó (`6.a–8.c` vagy saját osztályok), névre kattintós fájltallózás, automatikus lezárás kiértékelés után és megerősítéshez kötött *Újraolvasás* felülbírálás.
* **KRÉTA tanulóexport import**: a KRÉTA `tanulokexport.xlsx` fájljából (A és G oszlop, évfolyamszűrővel) egy kattintással létrehozhatók az osztálynévsorok.
* **Automatikus munkamenet-mentés és tanévválasztó**: minden javítási állapot és kézi pontmódosítás atomikusan elmentődik a `data/sessions/` mappába, **tanév, osztály és dolgozat** szerint elkülönítve (`<tanév>__<osztályId>__<dolgozatId>.json`). A fejlécben lévő tanévválasztóval a korábbi és az aktuális tanévek külön kezelhetők és exportálhatók.
* **Önálló HTML- és ZIP-riportok**:
  * **Tanulói riport (`.html`)**: hibaszűrővel, magyar nyelvű indoklással, internet nélkül megnyitható.
  * **Tanári összesítő (`.html`)**: osztálystatisztika, jegyeloszlás, ABC-sorrendű táblázat, feladatonkénti osztály-elemzés és egykattintásos *Nyomtatás / Mentés PDF-ként* gomb.
  * **ZIP export (`.zip`)**: az osztály összes tanulói riportja + tanári összesítő egy csomagban.
* **Hordozható működés**: a `runtime\node.exe` fájlnak köszönhetően telepítés és rendszergazdai jog nélkül fut (ténylegesen kipróbált környezet: **Windows 10 Pro, 22H2, 19045.6466**, pendrive-os indítás).

## Indítás

1. Kattints duplán az `inditas.bat` fájlra.
2. A program elindítja a helyi szervert a `http://localhost:3500` címen és automatikusan megnyitja a böngészőt.
3. A leállításhoz zárd be a parancssori ablakot.

## Hordozhatóság (pendrive)

A futáshoz szükséges fájlok és mappák:
`inditas.bat`, `server.js`, `package.json`, `runtime\`, `node_modules\`, `src\`, `public\`, `data\`.

A `Source\` mappa (amely a teljes iskolai KRÉTA exportot és a nyers forrásanyagokat tartalmazza) **nem szükséges** a futáshoz, és adatvédelmi okból érdemes kihagyni a pendrive-ról.

## Adatmentés és visszaállítás (éles használati rend)

* A program sérült vagy hibás szerkezetű JSON-fájl észlelésekor `.corrupt.<időbélyeg>.bak` másolatot készít — ez **a sérült fájl másolata** hibaelemzéshez, nem ép biztonsági mentés.
* Éles használatban ezért minden javítási alkalom után (rendszeresen) készíts külön másolatot az utolsó ép `data\` mappáról (`data\classes.json` és `data\sessions\`) az iskola kijelölt, biztonságos tárolójára.
* Sérülés esetén a szerver leállítása után az utolsó ép mentésből másold vissza az érintett fájlt a `data\` mappába, majd indítsd újra az alkalmazást.
