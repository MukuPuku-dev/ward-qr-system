# Office Citizenship QR Upload, AI Form Filler & Direct Auto-Print System

A complete local web application for Nepali government / ward / administration offices to let visitors scan a wall-mounted QR code, upload photos of their Nepali Citizenship Certificate, automatically fill out the **नेपाली नागरिकताको प्रमाण-पत्रको प्रतिलिपी पाउँ** application + **प्रतिलिपी ना. प्र. प. को लागि सिफारिस** form using AI Vision, and print directly to your computer's printer — with a one-click choice between **Review Before Printing** and **Direct Auto-Print**.

## Quick Start
1. Double-click `Start-Office-QR-System.bat` (or run `npm start` in this folder).
2. The **Office Dashboard** opens at `http://localhost:3847`.
3. Click **Print QR Poster** to print the A4 wall poster and stick it on your office wall.
4. Click **Settings** to:
   - Paste your **Google Gemini API Key** (free tier available at `https://aistudio.google.com/apikey`) or **OpenAI API Key** (or keep **Demo Mode** to test without an API key).
   - Select your computer's target printer (e.g., `Canon LBP2900`).
   - Customize default office district, Ward Chairperson name, title, and Wi-Fi info.
5. Use the top switch anytime to choose:
   - **Review First**: Uploads appear in the queue side-by-side with the original citizenship photos so you can inspect/edit and click **Print Directly**.
   - **Auto-Print Direct**: Uploads are analyzed by AI, converted to an A4 PDF, and sent straight to your computer's printer automatically.

## Letting Visitors' Phones Connect
- **Same Office Wi-Fi**: Phones connected to your office Wi-Fi can scan the QR code directly (`http://<your-computer-ip>:3847/upload`). If Windows Defender Firewall prompts on first run, allow **Private networks** for Node.js.
- **Mobile Data (Optional)**: If visitors aren't on your office Wi-Fi, you can run a free tunnel (such as `cloudflared tunnel --url http://localhost:3847`) and paste the generated `https://...trycloudflare.com` URL into **Settings → Custom Public URL**. The QR poster updates automatically!
