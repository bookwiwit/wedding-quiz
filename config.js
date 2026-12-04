// ตั้งค่าของเกม แก้ได้ตรงนี้ที่เดียว
window.QUIZ_CONFIG = {
  // ค่าจาก Firebase (Project settings > Your apps > SDK setup and configuration > Config)
  firebase: {
    apiKey: "AIzaSyCCDFHTp80dExzqlUdFhY9ekwK3enb4bUE",
    authDomain: "fon-book-quiz.firebaseapp.com",
    databaseURL: "https://fon-book-quiz-default-rtdb.asia-southeast1.firebasedatabase.app",
    projectId: "fon-book-quiz",
    appId: "1:749134214453:web:365eb34fe1668090dec87c"
  },
  room: "wedding",            // ชื่อห้อง (ไม่ต้องเปลี่ยน)
  couple: ["ฝน", "บุ๊ค"],      // ชื่อที่ขึ้นบนจอ
  seconds: 20,                // เวลาตอบต่อข้อ (วินาที)
  thanks: "ขอบคุณที่มาร่วมงานของเรา"
};
