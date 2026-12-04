# Cüzdan: kurulum

Cüzdan; kart harcamalarını, taksitleri, gelirleri ve borçları takip eden küçük bir web uygulaması. Sunucusu yok.

- **Kodu:** GitHub Pages'te ücretsiz olarak durur. Orada yalnızca kod olur, veri olmaz.
- **Verin:** Her cihazda, tarayıcının kendi deposunda tutulur.
- **Eşitleme:** Google Drive'ındaki tek bir dosya (`cuzdan-veri.json`) üzerinden yapılır. Bu dosyayı istersen bir parolayla şifreleyebilirsin.
- **Çevrimdışı:** Telefonda uygulama gibi kurulur ve internet olmadan da çalışır. İnternet geldiğinde eşitlersin.

> ⚠️ `cuzdan-baslangic.json` dosyası senin gerçek verini içerir. **Bu dosyayı GitHub'a yükleme.** Bu dosyayı uygulamanın içinden yükleyeceksin (3. adım).

---

## 1. Uygulamayı yayınla (GitHub Pages, ~5 dk)

1. github.com'da oturum aç. Ardından **New repository** ile yeni bir depo aç. Adı örneğin `cuzdan` olabilir, türü **Public** olsun. İçinde yalnızca kod olacağı için herkese açık olması sorun değil.
2. **Add file → Upload files** ile zip'teki dosyaların hepsini yükle: `index.html, app.js, core.js, io.js, sync.js, sw.js, manifest.webmanifest, icon-192.png, icon-512.png` ve `vendor` klasörü (PDF okuyucu). Klasörü sürükleyip bırakabilirsin. Yükledikten sonra **Commit changes** de.
3. Deponun **Settings → Pages** bölümüne gir. **Branch: main / (root)** seçip **Save** de.
4. 1–2 dakika içinde adresin hazır olur: `https://KULLANICIADIN.github.io/cuzdan/`

*Alternatif:* Netlify Drop'ta (app.netlify.com/drop) klasörü sürükleyip bırakman da yeterli. Bu durumda Google ayarındaki adres Netlify'ın verdiği adres olur.

## 2. Google Drive erişimi için Client ID al (~10 dk, bir kez)

1. **console.cloud.google.com** adresine gir ve üstten **Yeni proje** oluştur (ör. adı "Cuzdan").
2. **APIs & Services → Library** bölümünde **Google Drive API**'yi bul ve **Enable** de.
3. **Google Auth Platform (OAuth consent screen)** bölümünü doldur:
   - Kullanıcı türü: **External**
   - Uygulama adı "Cüzdan" olsun, destek e-postası olarak kendi Gmail adresini yaz.
   - **Audience / Test users** kısmına kendi Gmail adresini ekle. Uygulama "Testing" durumunda kalabilir, yayınlaman gerekmez.
4. **Clients → Create client** adımları:
   - Tür: **Web application**
   - **Authorized JavaScript origins** alanına şunu ekle: `https://KULLANICIADIN.github.io`. Sonda `/cuzdan` olmasın, sadece alan adı.
   - **Create** dedikten sonra çıkan **Client ID**'yi kopyala. `…apps.googleusercontent.com` ile biter.

Uygulama yalnızca `drive.file` iznini ister. Bu izinle Drive'ında **sadece kendi oluşturduğu dosyayı** görebilir, diğer dosyalarına erişemez. Giriş sırasında "Google bu uygulamayı doğrulamadı" uyarısı çıkarsa **Devam**'a bas. Uygulama senin, sen oluşturdun.

## 3. Bilgisayarda ilk açılış

1. Adresi Chrome'da aç. Adres çubuğundaki "Uygulamayı yükle" simgesiyle masaüstüne de kurabilirsin.
2. Karşılama ekranında **Başlangıç dosyasını yükle** seçeneğine tıkla ve `cuzdan-baslangic.json` dosyasını seç.
3. **Ayarlar → Google Drive eşitleme** bölümüne gir:
   - Client ID'yi yapıştır.
   - *(İsteğe bağlı)* Bir şifreleme parolası belirle.
   - **Bağlan ve eşitle**'ye bas, Google hesabınla giriş yapıp izin ver.
4. Drive'ında `cuzdan-veri.json` dosyası oluşur.

## 4. Telefonda (Android)

1. Aynı adresi **Chrome**'da aç. Sağ üstteki ⋮ menüsünden **Ana ekrana ekle / Uygulamayı yükle**'yi seç.
2. Uygulamayı aç. **Ayarlar** bölümüne aynı Client ID'yi yapıştır, parola koyduysan aynı parolayı gir. Ardından **Bağlan ve eşitle**'ye bas. Bütün verin Drive'dan gelir.

## Günlük kullanım

- **Harcama ekle:** Sağ alttaki **+** düğmesine bas. Tutarı ve işyerini yaz. Kategori, geçmiş kayıtlarına bakılarak otomatik önerilir. Taksitliyse taksit sayısını seç. Taksitlerin ayları kendiliğinden açılır.
- **Ekstre:** Ekstreyi PDF olarak indir ve **Daha fazla → Ekstre içe aktar** ile yükle.
  - Ziraat ve Yapı Kredi PDF ekstreleri doğrudan tanınır: banka, kart(lar), dönem ve taksitler kendiliğinden bulunur.
  - Uygulama ekstreyi kendi içinde sağlamasını yaparak kontrol eder: önceki borç + harcamalar − ödemeler = dönem borcu.
  - Daha önce girdiğin kayıtlar tekrar eklenmez. Taksit planların ekstreyle karşılaştırılır: eksik planlar eklenir, hatalı olanlar düzeltilir, ekstrede görünmeyenler için silme önerilir.
  - Ödeme ve iade satırları eklenmez.
  - Kategoriler geçmiş seçimlerinden otomatik gelir. Değiştirdiğin her kategori, bir sonraki ekstrede öğrenilmiş olarak gelir.
  - Excel/CSV ekstre ya da kopyala-yapıştır da çalışır; o durumda sütunları bir kez seçmen gerekir.
- **Eşitleme:** Sağ üstteki etiket durumu gösterir.
  - Google oturumu yaklaşık 1 saat geçerli. Oturum açıkken değişiklikler birkaç saniye içinde kendiliğinden Drive'a gider.
  - Süre dolunca etikette "Eşitlemek için dokun" yazar. Bir dokunuş yeter.
  - Aynı kaydı iki cihazda birden değiştirirsen son değiştirdiğin kazanır. Farklı kayıtlar hiçbir zaman birbirini ezmez.
- **Gelir ve sabitler:** Maaş, ÖZÇAĞRI ve aylık yatırım/borç ödemesini buradan girersin. **Bu ayı yıl sonuna kadar uygula** ile tek tıkla yayabilirsin.
- **Yedek:** **Ayarlar → Excel'e aktar** ile istediğin an eski düzene benzer bir .xlsx alırsın. Sayfaları Harcamalar, Taksitler, Yıllık ve Borçlar'dır. **Yedek indir** ile de tam bir JSON yedeği alabilirsin.

## Kontrol etmen gerekenler

- **Kesim günleri:** Ziraat ve Yapı Kredi için her ekstre yüklemesinde kendiliğinden güncellenir (ekstredeki bu ve sonraki kesim tarihlerinden). Vakıf için şimdilik 13 yazılı; **Ayarlar → Kartlar** bölümünden düzelt.
- **Mayıs–Eylül 2026:** Excel'deki YILLIK sayfasında bu ayların toplamları elle yazılmıştı ve detay satırlarının bir kısmı yoktu. Toplamlar aynı kalsın diye her aya bir "Excel'den aktarılan dönem toplamı (detaysız)" kaydı eklendi.
- **Eski taksitler:** Excel'deki 15 taksit planı aktarıldı. Bunların Kasım 2026 öncesine düşen taksitleri özetlere katılmadı, çünkü Excel'de de sayılmamışlardı. Taksitlere kategori atanmamış. İstersen birine dokunup kategori seçebilirsin.

## Güncelleme

GitHub'daki dosyaları yenileriyle değiştirmen yeterli. Verine dokunulmaz.
