# Nexus Gathering Hub

أريدك أن تكمل مشروع NEXUS الموجود في الملفات المرفقة، وليس إنشاء مشروع جديد من الصفر.



حافظ على التصميم الحالي والهوية البصرية، ثم نفّذ الميزات التالية بشكل فعلي ومتكامل:



1. المكالمات:



- مكالمات صوتية وفيديو باستخدام WebRTC.

- مشاركة الشاشة.

- كتم وتشغيل المايك.

- كتم وتشغيل صوت السماعة.

- واجهة للمكالمات الجماعية.

- معالجة أذونات المايك والكاميرا وأخطاء الاتصال.



2. الحسابات والملفات الشخصية:



- تسجيل وإنشاء حساب بالبريد الإلكتروني والتحقق منه.

- صورة شخصية وبانر.

- اسم مستخدم فريد واسم عرض.

- إمكانية تسجيل الدخول والخروج والتبديل بين الحسابات.

- إضافة الأصدقاء وحظر المستخدمين.



3. السيرفرات والمجموعات:



- إنشاء السيرفرات والقنوات.

- محادثات نصية وصوتية.

- صلاحيات للأعضاء والإدارة.



4. البوتات:



- نظام إضافة بوتات وإدارتها.

- واجهة لإعداد أوامر البوتات وصلاحياتها.

- لا تضع مفاتيح API السرية في الواجهة الأمامية.



5. قاعدة البيانات والأمان:



- استخدم Supabase للمصادقة وقاعدة البيانات والتخزين والوقت الحقيقي.

- أضف سياسات RLS لحماية بيانات المستخدمين.

- لا تضع مفاتيح الخدمة السرية في كود المتصفح.



6. النشر:



- انشر الموقع على رابط HTTPS دائم.

- اجعل الموقع متوافقًا مع الجوال والكمبيوتر.



مهم جدًا:



- افحص المشروع الحالي أولًا وافهم بنيته قبل تعديل الملفات.

- لا تحذف الميزات الموجودة.

- لا تستخدم أزرارًا شكلية؛ كل ميزة يجب أن تعمل فعليًا.

- نفّذ العمل على مراحل، واختبر كل ميزة، وأصلح الأخطاء قبل الانتقال للمرحلة التالية.

- أخبرني بأي خدمة خارجية أو إعدادات أو مفاتيح أحتاج توفيرها.

- لا تدّعِ أن المكالمات أو مشاركة الشاشة تعمل قبل اختبارها فعليًا.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://nexus-gathering-hub.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/472c0b4e-bcc2-4576-99ac-a900ab926ffc).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
