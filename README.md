# אלון שלו ושות' – אתר המשרד

אתר תדמית סטטי (Eleventy) עם מערכת ניהול תוכן (Decap CMS), מתארח ב-Netlify.

## פיתוח מקומי
```bash
npm install
npm start               # http://localhost:8080
npx decap-server        # בחלון נוסף – לעבודה עם /admin מקומית
```

## מבנה
| תיקייה | תוכן |
|---|---|
| `src/practice/` | תחומי התמחות (כולל הגדרות הסליידר) |
| `src/team/` | חברי הצוות |
| `src/blog/posts/` | מאמרי הבלוג |
| `src/_data/site.json` | פרטי התקשרות |
| `src/_data/home.json` | תכני עמוד הבית |
| `src/pages/` | מדיניות פרטיות, הצהרת נגישות |
| `src/assets/uploads/` | תמונות (מועלות גם דרך מערכת הניהול) |
| `src/admin/` | הגדרות מערכת הניהול |

## ענפים
- `dev` – פיתוח ובדיקות (תצוגה מקדימה ב-Netlify)
- `main` – האתר החי. שינויים מגיעים דרך Pull Request מ-`dev`, ומאמרים/תמונות שמתפרסמים במערכת הניהול נשמרים ישירות ל-`main`.

## הפעלת מערכת הניהול ב-Netlify (פעם אחת)
1. Project configuration → Identity → **Enable Identity**
2. Registration → **Invite only**
3. Identity → Services → **Enable Git Gateway**
4. Identity → **Invite users** – הזמנת צוות המשרד במייל
5. הכניסה לניהול: `/admin`
