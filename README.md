Bayi Yönetim Sistemi - prototype

Bu proje küçük bir prototip: Node.js + Express + SQLite kullanır.

Seeded hesaplar:
- Yönetici: admin / admin123
- Bayi: bayi1 / bayi123 (indirim: %5)

Kurulum (Windows PowerShell):

```powershell
cd 'c:/Users/Bekir/Desktop/Customs'
npm install
npm start
```

Ardından tarayıcıda http://localhost:3000 adresine gidin.

Yapılacak sonraki adımlar:
- Güvenlik: session secret, CSRF, input validation
- Daha iyi error handling ve kullanıcı yönetimi
- API ve frontend i ayrı projeye ayırma (React/SPA)
- Testler ekleme
