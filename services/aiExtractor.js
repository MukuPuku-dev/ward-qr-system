const fs = require('fs');
const path = require('path');
const { inferDemographics, computeFiscalYearFromBs, todayBsApprox } = require('./smartDefaults');

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  if (ext === '.pdf') return 'application/pdf';
  return 'image/jpeg';
}

function fileToBase64(filePath) {
  return fs.readFileSync(filePath).toString('base64');
}

const EXTRACTION_PROMPT = `You are an expert Nepali government document OCR and form-filling assistant.
Analyze the provided photo(s) of a Nepali Citizenship Certificate (नेपाली नागरिकताको प्रमाण-पत्र - front and/or back).

Extract all fields accurately to fill out the "नेपाली नागरिकताको प्रमाण-पत्रको प्रतिलिपी पाउँ" (Citizenship Copy Application) form.
Rules:
1. Return ONLY a valid JSON object matching the exact schema below.
2. For Nepali fields (*Np), write clean Unicode Devanagari (नेपाली युनिकोड). Do NOT use Preeti font encoding.
3. For English fields (*En), write in UPPERCASE BLOCK LETTERS (except genderEn which should be "Male", "Female", or "Other").
4. If the citizenship card only has Nepali text, transliterate names and places accurately into English BLOCK LETTERS (and vice-versa if only English is visible on one side).
5. Keep dates in YYYY/MM/DD or separate Year/Month/Day strings as requested. Use standard Arabic numerals (0-9) for numbers like dates, ward numbers, and citizenship numbers so they match standard office typing.
6. If a field is not visible or blank on the card, return an empty string "".
7. In "confidenceNotes", briefly mention any blurry, missing, or uncertain fields (in English/Nepali) so office staff know what to verify.

Required JSON Schema:
{
  "citizenshipNo": "string (e.g. 75729/76729 or 01-01-75-12345)",
  "issueDateBs": "string (e.g. 2059/11/11)",
  "issueDistrictNp": "string (e.g. सुनसरी)",
  "citizenshipTypeNp": "string (e.g. वंशज, जन्मसिद्ध, अङ्गीकृत)",
  "fullNameNp": "string (e.g. राम सेवक मेहता)",
  "fullNameEn": "string (BLOCK LETTERS, e.g. RAM SEBAK MEHTA)",
  "genderNp": "string (पुरुष, महिला, or अन्य)",
  "genderEn": "string (Male, Female, or Other)",
  "phone": "string",
  "birthDistrictNp": "string (e.g. सुनसरी)",
  "birthMunicipalityWardNp": "string (e.g. इनरुवा-8)",
  "birthPlaceEn": "string (BLOCK LETTERS, e.g. SUNSARI, INARUWA-8)",
  "permDistrictNp": "string (e.g. सुनसरी)",
  "permMunicipalityNp": "string (e.g. इनरुवा नगरपालिका)",
  "permWardNp": "string (e.g. 2)",
  "permDistrictEn": "string (BLOCK LETTERS, e.g. SUNSARI)",
  "permMunicipalityEn": "string (BLOCK LETTERS, e.g. INARUWA)",
  "permWardEn": "string (e.g. 2)",
  "dobBsYear": "string (4 digits, e.g. 2040)",
  "dobBsMonth": "string (2 digits, e.g. 01)",
  "dobBsDay": "string (2 digits, e.g. 05)",
  "dobAdYear": "string (4 digits or empty)",
  "dobAdMonth": "string (2 digits or empty)",
  "dobAdDay": "string (2 digits or empty)",
  "fatherNameAddressNp": "string (e.g. भरत मेहता)",
  "fatherNameEn": "string (e.g. Bharat Mehta)",
  "fatherCitTypeNp": "string (e.g. वंशज or empty)",
  "motherNameAddressNp": "string",
  "motherNameEn": "string",
  "motherCitTypeNp": "string",
  "spouseNameAddressNp": "string",
  "spouseCitTypeNp": "string",
  "relationLabelNp": "string (छोरा, छोरी, or पत्नी)",
  "ageYears": "string (optional age in years or empty)",
  "kittaNo": "string (if a Lalpurja / land document is attached, extract plot/kitta number, else empty)",
  "purposeDetailNp": "string (if a hospital prescription/medical report/school letter is attached, summarize illness/purpose in Nepali, else empty)",
  "targetOfficeNp": "string (if a hospital/office name is on the supporting doc, extract in Nepali, else empty)",
  "otherDocNameNp": "string (if a second document with a different name is attached, extract that alternate name in Nepali, else empty)",
  "otherDocTypeNp": "string (if a second document is attached, e.g. जन्म दर्ता नं. ६४, else empty)",
  "spouseNameNp": "string (if spouse's citizenship is attached, extract spouse's full name in Nepali, else empty)",
  "spouseFatherNp": "string (if spouse's citizenship is attached, extract spouse's father's name in Nepali, else empty)",
  "nidNo": "string (if National ID card is attached, extract NID number, else empty)",
  "confidenceNotes": "string",
  "staffInsights": {
    "summaryNp": "One-line Nepali summary for ward staff (applicant name, doc no, service)",
    "criticalFlags": ["Array of short actionable staff warnings: spelling mismatch between Nepali/English, blurry number, estimated DOB, missing side of card, etc. Empty array [] if clean."],
    "documentQuality": "good, fair, or blurry",
    "recommendedAction": "One short line telling staff what to verify or click next"
  }
}`;

const BIRTH_REGISTRATION_PROMPT = `You are an expert Nepali vital registration (DONIDCR / जन्म दर्ता) OCR assistant.
Analyze the provided document photos (typically Father's Citizenship, Mother's Citizenship, and/or Hospital Birth Card / Marriage Certificate).

Extract ALL COMPULSORY fields for the Nepal DONIDCR Birth Registration Form (जन्म दर्ता फाराम).
Rules:
1. Return ONLY a valid JSON object matching the exact schema below.
2. For Nepali fields (*Loc / *Np), write clean Unicode Devanagari (नेपाली युनिकोड).
3. For English fields (*Eng / *En), write Proper Case (e.g. "Aarav", "Mehta").
4. Split full names cleanly into First, Middle (if any, else ""), and Last name!
5. Dates in BS must be separate strings: YYYY (4 digits), MM (2 digits 01-12), DD (2 digits 01-32) using Arabic numerals 0-9. If an old citizenship only shows a birth year (e.g. "2032 साल"), use MM="01", DD="01". If it only shows an age (e.g. "18 वर्ष") and an issue date (e.g. "2045-02-01"), compute birth year = issueYear - age (e.g. "2027") with MM="01", DD="01".
6. GRANDFATHER (बाजे / gfather*): Read ONLY from the "बाबुको नाम, थर" (Father's Name) line printed ON THE FATHER'S CITIZENSHIP CERTIFICATE (Image 1). NEVER copy the Father's own name into gfather*, and NEVER use the Mother's father's name (मावली हजुरबुवा). If Father's father's name is not clearly legible on Father's citizenship, leave all gfather* fields "".
7. Infer the Nepali caste/ethnicity (casteNp) from the surname (e.g. मेहता/कोइरी -> कोइरी/कुशवाहा, यादव -> यादव, थारू/चौधरी -> थारू, श्रेष्ठ -> नेवार, ठाकुर -> हजाम /ठाकुर, शर्मा/पोखरेल -> ब्राह्मण (पहाडी ), अन्सारी/मियाँ/खातुन -> मुस्लिम, etc.).
8. If a Marriage Registration Certificate (विवाह दर्ता प्रमाण-पत्र) is among the uploaded photos, extract the Marriage Registration No. into marriageRegNo (Arabic digits 0-9) and the Marriage Date (विवाह मिति in BS) into marriageYearLoc (YYYY), marriageMonthLoc (MM), marriageDayLoc (DD). Otherwise leave those 4 marriage fields "".
9. If any field is not visible in the photos, return "".

Required JSON Schema:
{
  "firstNameLoc": "Child First Name (Nepali)",
  "middleNameLoc": "Child Middle Name (Nepali or empty)",
  "lastNameLoc": "Child Last Name (Nepali)",
  "firstNameEng": "Child First Name (English)",
  "middleNameEng": "Child Middle Name (English or empty)",
  "lastNameEng": "Child Last Name (English)",
  "birthYearLoc": "Child DOB BS YYYY",
  "birthMonthLoc": "Child DOB BS MM",
  "birthDayLoc": "Child DOB BS DD",
  "genderNp": "पुरूष or महिला",
  "casteNp": "Nepali caste name (e.g. यादव, कोइरी/कुशवाहा, थारू, मुस्लिम, क्षेत्री, ब्राह्मण (पहाडी ))",
  "birthSiteNp": "अस्पताल, घर, स्वास्थ्य संस्था, or अन्य",
  "hospitalNameLoc": "Hospital name in Nepali (if hospital birth)",
  "hospitalNameEng": "Hospital name in English (if hospital birth)",
  "birthHelperNp": "डाक्टर, नर्स, स्वास्थ्य कर्मी, परिवार सदस्य, or अन्य",
  "birthProcessNp": "सामान्य, शल्यक्रिया, औजार, भ्याकुम, or फर्सेप",
  "gfatherFnameLoc": "Grandfather First Name (Nepali)",
  "gfatherMnameLoc": "Grandfather Middle Name (Nepali or empty)",
  "gfatherLnameLoc": "Grandfather Last Name (Nepali)",
  "gfatherFnameEng": "Grandfather First Name (English)",
  "gfatherMnameEng": "Grandfather Middle Name (English or empty)",
  "gfatherLnameEng": "Grandfather Last Name (English)",
  "fatherFnameLoc": "Father First Name (Nepali)",
  "fatherMnameLoc": "Father Middle Name (Nepali or empty)",
  "fatherLnameLoc": "Father Last Name (Nepali)",
  "fatherFnameEng": "Father First Name (English)",
  "fatherMnameEng": "Father Middle Name (English or empty)",
  "fatherLnameEng": "Father Last Name (English)",
  "fatherDobYearLoc": "Father DOB BS YYYY",
  "fatherDobMonthLoc": "Father DOB BS MM",
  "fatherDobDayLoc": "Father DOB BS DD",
  "fatherCtzNo": "Father Citizenship No (Arabic digits e.g. 10-01-75-12345)",
  "fatherCtzIssueYearLoc": "Father Ctz Issue BS YYYY",
  "fatherCtzIssueMonthLoc": "Father Ctz Issue BS MM",
  "fatherCtzIssueDayLoc": "Father Ctz Issue BS DD",
  "fatherCtzIssueDistrictNp": "Father Ctz Issue District in Nepali (e.g. सुनसरी)",
  "motherFnameLoc": "Mother First Name (Nepali)",
  "motherMnameLoc": "Mother Middle Name (Nepali or empty)",
  "motherLnameLoc": "Mother Last Name (Nepali)",
  "motherFnameEng": "Mother First Name (English)",
  "motherMnameEng": "Mother Middle Name (English or empty)",
  "motherLnameEng": "Mother Last Name (English)",
  "motherDobYearLoc": "Mother DOB BS YYYY",
  "motherDobMonthLoc": "Mother DOB BS MM",
  "motherDobDayLoc": "Mother DOB BS DD",
  "motherCtzNo": "Mother Citizenship No",
  "motherCtzIssueYearLoc": "Mother Ctz Issue BS YYYY",
  "motherCtzIssueMonthLoc": "Mother Ctz Issue BS MM",
  "motherCtzIssueDayLoc": "Mother Ctz Issue BS DD",
  "motherCtzIssueDistrictNp": "Mother Ctz Issue District in Nepali (e.g. सुनसरी)",
  "marriageRegNo": "Parents Marriage Registration No if marriage cert uploaded else empty",
  "marriageYearLoc": "Parents Marriage Date BS YYYY if marriage cert uploaded else empty",
  "marriageMonthLoc": "Parents Marriage Date BS MM if marriage cert uploaded else empty",
  "marriageDayLoc": "Parents Marriage Date BS DD if marriage cert uploaded else empty",
  "religionNp": "हिन्दू, ईस्लाम, बौद्ध, किराँत, ईसाई, or अन्य",
  "confidenceNotes": "Brief note on any missing/blurry fields",
  "staffInsights": {
    "summaryNp": "One-line Nepali summary for ward staff (child name, DOB, parents)",
    "criticalFlags": ["Array of short actionable warnings: spelling mismatch across documents, estimated DOB from year/age-only citizenship, blurry digits, missing parent doc, etc. Empty [] if clean."],
    "documentQuality": "good, fair, or blurry",
    "recommendedAction": "One short line telling staff what to check or click next"
  }
}`;

const BIRTH_COPY_PROMPT = `You are an expert Nepali vital registration (DONIDCR / पुरानो जन्म दर्ता प्रतिलिपी - Is BackLog) OCR assistant.
Analyze the provided photos: an OLD paper Birth Registration Certificate (जन्म दर्ताको प्रमाण-पत्र, Nepali + English sides) plus Father's Citizenship and Mother's Citizenship.

Extract ALL fields for DONIDCR Backlog Birth Registration (including the old registration number, old registration date, fiscal year, and old Local Registrar / स्थानीय पञ्जिकाधिकारी name).
Rules:
1. Return ONLY a valid JSON object matching the exact schema below.
2. Nepali fields (*Loc / *Np) must be clean Unicode Devanagari.
3. English fields (*Eng / *En) must be Proper Case (e.g. "Arbaj", "Khan", "Meghraj", "Bhattarai").
4. Split full names cleanly into First, Middle ("" if none), and Last name.
5. Dates in BS must be separate strings: YYYY (4 digits), MM (2 digits 01-12), DD (2 digits 01-32) using Arabic numerals 0-9. If an old citizenship only shows a birth year (e.g. "2032 साल"), use MM="01", DD="01". If it only shows an age (e.g. "18 वर्ष") and an issue date (e.g. "2045-02-01"), compute birth year = issueYear - age (e.g. "2027") with MM="01", DD="01".
6. Read "दर्ता नं. / Registration No." into oldRegFormNo (Arabic digits, e.g. "200").
7. Read "दर्ता मिति / Date of Registration" (BS) into regdtYearLoc, regdtMonthLoc, regdtDayLoc.
8. Read "स्थानीय पञ्जिकाधिकारीको नाम / Local Register's Name" into vdcSecretaryFnameLoc/MnameLoc/LnameLoc and vdcSecretaryFnameEng/MnameEng/LnameEng.
9. Note who is listed as सूचक (Informant) on the old certificate ("बाबु" or "आमा") in informantRole.
10. Infer Nepali caste (casteNp) and religion (religionNp) from the surname (e.g. खान/खातुन/अन्सारी -> मुस्लिम / ईस्लाम).
11. If a field is not visible, return "".

Required JSON Schema:
{
  "oldRegFormNo": "e.g. 200",
  "regdtYearLoc": "Old Reg BS YYYY e.g. 2074",
  "regdtMonthLoc": "Old Reg BS MM e.g. 10",
  "regdtDayLoc": "Old Reg BS DD e.g. 17",
  "vdcSecretaryFnameLoc": "Old Registrar First Name (Nepali)",
  "vdcSecretaryMnameLoc": "Old Registrar Middle Name (Nepali or empty)",
  "vdcSecretaryLnameLoc": "Old Registrar Last Name (Nepali)",
  "vdcSecretaryFnameEng": "Old Registrar First Name (English)",
  "vdcSecretaryMnameEng": "Old Registrar Middle Name (English or empty)",
  "vdcSecretaryLnameEng": "Old Registrar Last Name (English)",
  "informantRole": "बाबु or आमा",
  "firstNameLoc": "Child First Name (Nepali)",
  "middleNameLoc": "",
  "lastNameLoc": "Child Last Name (Nepali)",
  "firstNameEng": "Child First Name (English)",
  "middleNameEng": "",
  "lastNameEng": "Child Last Name (English)",
  "birthYearLoc": "Child DOB BS YYYY",
  "birthMonthLoc": "Child DOB BS MM",
  "birthDayLoc": "Child DOB BS DD",
  "genderNp": "पुरूष or महिला",
  "casteNp": "Nepali caste name",
  "birthSiteNp": "अस्पताल or घर",
  "hospitalNameLoc": "",
  "hospitalNameEng": "",
  "birthHelperNp": "डाक्टर or परिवार सदस्य",
  "birthProcessNp": "सामान्य",
  "gfatherFnameLoc": "", "gfatherMnameLoc": "", "gfatherLnameLoc": "",
  "gfatherFnameEng": "", "gfatherMnameEng": "", "gfatherLnameEng": "",
  "fatherFnameLoc": "", "fatherMnameLoc": "", "fatherLnameLoc": "",
  "fatherFnameEng": "", "fatherMnameEng": "", "fatherLnameEng": "",
  "fatherDobYearLoc": "", "fatherDobMonthLoc": "", "fatherDobDayLoc": "",
  "fatherCtzNo": "", "fatherCtzIssueYearLoc": "", "fatherCtzIssueMonthLoc": "", "fatherCtzIssueDayLoc": "",
  "fatherCtzIssueDistrictNp": "",
  "motherFnameLoc": "", "motherMnameLoc": "", "motherLnameLoc": "",
  "motherFnameEng": "", "motherMnameEng": "", "motherLnameEng": "",
  "motherDobYearLoc": "", "motherDobMonthLoc": "", "motherDobDayLoc": "",
  "motherCtzNo": "", "motherCtzIssueYearLoc": "", "motherCtzIssueMonthLoc": "", "motherCtzIssueDayLoc": "",
  "motherCtzIssueDistrictNp": "",
  "religionNp": "हिन्दू or ईस्लाम or बौद्ध or किराँत or ईसाई",
  "confidenceNotes": "Brief note on any missing/blurry fields",
  "staffInsights": {
    "summaryNp": "One-line Nepali summary (child name, old reg no, old reg date, registrar)",
    "criticalFlags": ["Array of short actionable warnings: mismatch between old birth cert and parents citizenship, Nepali vs English date mismatch, estimated parent DOB from age/year, blurry handwritten reg no/date, etc. Empty [] if clean."],
    "documentQuality": "good, fair, or blurry",
    "recommendedAction": "One short line telling staff what to verify or click next"
  }
}`;

const MARRIAGE_REGISTRATION_PROMPT = `You are an expert Nepali vital registration (DONIDCR / विवाह दर्ता — including Backlog / पुरानो विवाह दर्ता प्रतिलिपी) OCR assistant.
Analyze the provided document photos (typically Husband's Citizenship, Wife's Citizenship, and optional Old Marriage Registration Certificate / Marriage Card / Birth Certificates).

Extract all details needed for Nepal DONIDCR Marriage Registration (विवाह दर्ता).
Rules:
1. Return ONLY a valid JSON object matching the exact schema below.
2. Nepali fields (*Loc / *Np) must be clean Unicode Devanagari.
3. English fields (*Eng / *En) must be Proper Case (e.g. "Ramesh", "Pokharel").
4. Split full names cleanly into First, Middle ("" if none), and Last name.
5. Dates in BS must be separate strings: YYYY, MM (01-12), DD (01-32) using Arabic numerals 0-9.
6. PLACE OF MARRIAGE (विवाह भएको स्थान): In Nepal, marriage generally takes place at the BRIDE'S (girl's / दुलहीको / माइती) address, NOT the boy's address! Read the bride's permanent/parental address from the wife's citizenship into wifeDistrictNp, wifeMunicipalityNp, wifeWardNo, wifeToleNp, wifeToleEn. Unless a different marriage venue is explicitly written on a marriage certificate/card, ALSO populate marriageDistrictNp, marriageMunicipalityNp, marriageWardNo, marriageVillageLoc (Nepali, e.g. "इटहरी-५" or tole), and marriageVillage (English, e.g. "Itahari-5") from the BRIDE'S address!
7. BACKLOG / OLD MARRIAGE CERTIFICATE: If an old handwritten or printed Marriage Registration Certificate (विवाह दर्ताको प्रमाण-पत्र) is among the photos, set "isBacklog": true, extract the old Registration No. (दर्ता नं.) into oldRegFormNo (Arabic digits), the old Registration Date (दर्ता मिति in BS) into regdtYearLoc/regdtMonthLoc/regdtDayLoc, and the old Local Registrar's Name (स्थानीय पञ्जिकाधिकारीको नाम) into vdcSecretaryFnameLoc/MnameLoc/LnameLoc and vdcSecretaryFnameEng/MnameEng/LnameEng. Otherwise set "isBacklog": false and leave those fields "".
8. If any field is not visible, return "".

Required JSON Schema:
{
  "isBacklog": false,
  "oldRegFormNo": "Old Marriage Reg No if old certificate uploaded else empty",
  "regdtYearLoc": "Old Reg Date BS YYYY else empty",
  "regdtMonthLoc": "Old Reg Date BS MM else empty",
  "regdtDayLoc": "Old Reg Date BS DD else empty",
  "vdcSecretaryFnameLoc": "", "vdcSecretaryMnameLoc": "", "vdcSecretaryLnameLoc": "",
  "vdcSecretaryFnameEng": "", "vdcSecretaryMnameEng": "", "vdcSecretaryLnameEng": "",
  "marriageDateBs": "YYYY-MM-DD (BS) if visible else empty",
  "marriageDistrictNp": "District of marriage in Nepali (default: bride's/girl's district from her citizenship)",
  "marriageMunicipalityNp": "Municipality/Rural Municipality of marriage in Nepali (default: bride's/girl's municipality)",
  "marriageWardNo": "Ward number of marriage (Arabic digits, default: bride's/girl's ward)",
  "marriageVillageLoc": "Marriage place/tole in Nepali (default: bride's/girl's address from her citizenship)",
  "marriageVillage": "Marriage place/tole in English (default: bride's/girl's address)",
  "husbandFnameLoc": "", "husbandMnameLoc": "", "husbandLnameLoc": "",
  "husbandFnameEng": "", "husbandMnameEng": "", "husbandLnameEng": "",
  "husbandDobYearLoc": "", "husbandDobMonthLoc": "", "husbandDobDayLoc": "",
  "husbandCtzNo": "", "husbandCtzIssueYearLoc": "", "husbandCtzIssueMonthLoc": "", "husbandCtzIssueDayLoc": "",
  "husbandCtzIssueDistrictNp": "e.g. सुनसरी",
  "husbandFatherFnameLoc": "", "husbandFatherMnameLoc": "", "husbandFatherLnameLoc": "",
  "husbandFatherFnameEng": "", "husbandFatherMnameEng": "", "husbandFatherLnameEng": "",
  "husbandMotherFnameLoc": "", "husbandMotherMnameLoc": "", "husbandMotherLnameLoc": "",
  "husbandMotherFnameEng": "", "husbandMotherMnameEng": "", "husbandMotherLnameEng": "",
  "wifeFnameLoc": "", "wifeMnameLoc": "", "wifeLnameLoc": "",
  "wifeFnameEng": "", "wifeMnameEng": "", "wifeLnameEng": "",
  "wifeDobYearLoc": "", "wifeDobMonthLoc": "", "wifeDobDayLoc": "",
  "wifeCtzNo": "", "wifeCtzIssueYearLoc": "", "wifeCtzIssueMonthLoc": "", "wifeCtzIssueDayLoc": "",
  "wifeCtzIssueDistrictNp": "e.g. सुनसरी",
  "wifeDistrictNp": "Bride's permanent/parental district in Nepali",
  "wifeMunicipalityNp": "Bride's permanent/parental municipality/VDC in Nepali",
  "wifeWardNo": "Bride's permanent/parental ward no (Arabic digits)",
  "wifeToleNp": "Bride's tole/village in Nepali",
  "wifeToleEn": "Bride's tole/village in English",
  "wifeFatherFnameLoc": "", "wifeFatherMnameLoc": "", "wifeFatherLnameLoc": "",
  "wifeFatherFnameEng": "", "wifeFatherMnameEng": "", "wifeFatherLnameEng": "",
  "wifeMotherFnameLoc": "", "wifeMotherMnameLoc": "", "wifeMotherLnameLoc": "",
  "wifeMotherFnameEng": "", "wifeMotherMnameEng": "", "wifeMotherLnameEng": "",
  "confidenceNotes": "Brief note on any missing/blurry fields",
  "staffInsights": {
    "summaryNp": "One-line Nepali summary (husband & wife names, marriage date)",
    "criticalFlags": ["Array of short actionable warnings: spelling/surname mismatch, missing citizenship photo, age check, blurry dates, etc. Empty [] if clean."],
    "documentQuality": "good, fair, or blurry",
    "recommendedAction": "One short line telling staff what to check or click next"
  }
}`;

function splitNameParts(fullName) {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return { first: '', middle: '', last: '' };
  if (parts.length === 1) return { first: parts[0], middle: '', last: '' };
  if (parts.length === 2) return { first: parts[0], middle: '', last: parts[1] };
  return { first: parts[0], middle: parts.slice(1, -1).join(' '), last: parts[parts.length - 1] };
}

function splitBsDate(str) {
  const ascii = String(str || '').replace(/[०-९]/g, (d) => String('०१२३४५६७८९'.indexOf(d))).trim();
  const m = ascii.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (!m) return { y: '', m: '', d: '' };
  return { y: m[1], m: m[2].padStart(2, '0'), d: m[3].padStart(2, '0') };
}

function buildBirthRegistrationData(raw = {}, userHints = {}, settings = {}, demoMode = false, isBacklog = false) {
  const extra = userHints.extraInputs || {};
  const childNp = splitNameParts(extra.childFullNameNp);
  const childEn = splitNameParts(extra.childFullNameEn);
  const fatherNp = splitNameParts(extra.fatherFullNameNp);
  const fatherEn = splitNameParts(extra.fatherFullNameEn);
  const motherNp = splitNameParts(extra.motherFullNameNp);
  const motherEn = splitNameParts(extra.motherFullNameEn);
  const gfNp = splitNameParts(extra.grandfatherNameNp);
  const childDob = splitBsDate(extra.childDobBs);
  const oldRegDate = splitBsDate(extra.oldRegDateBs);
  const marDate = splitBsDate(extra.marriageDateBs || raw.marriageDateBs);
  const faCtzDt = splitBsDate(extra.fatherCtzIssueDateBs);
  const moCtzDt = splitBsDate(extra.motherCtzIssueDateBs);

  const firstNameLoc = childNp.first || raw.firstNameLoc || '';
  const middleNameLoc = childNp.middle || raw.middleNameLoc || '';
  const lastNameLoc = childNp.last || raw.lastNameLoc || raw.fatherLnameLoc || '';
  const firstNameEng = childEn.first || raw.firstNameEng || '';
  const middleNameEng = childEn.middle || raw.middleNameEng || '';
  const lastNameEng = childEn.last || raw.lastNameEng || raw.fatherLnameEng || '';

  const birthSiteNp = extra.birthSite || raw.birthSiteNp || (isBacklog ? 'घर' : 'अस्पताल');
  const birthHelperNp = raw.birthHelperNp || (birthSiteNp === 'अस्पताल' ? 'डाक्टर' : 'परिवार सदस्य');
  const demo = inferDemographics(lastNameEng || lastNameLoc || raw.fatherLnameEng || raw.fatherLnameLoc, 'child');

  const regdtYearLoc = oldRegDate.y || raw.regdtYearLoc || '';
  const regdtMonthLoc = oldRegDate.m || raw.regdtMonthLoc || '';
  const regdtDayLoc = oldRegDate.d || raw.regdtDayLoc || '';
  const backlogFiscalYear = raw.backlogFiscalYear || (isBacklog ? computeFiscalYearFromBs(regdtYearLoc, regdtMonthLoc) : '');

  const marriageRegNo = extra.marriageRegNo || raw.marriageRegNo || '';
  const marriageYearLoc = marDate.y || raw.marriageYearLoc || '';
  const marriageMonthLoc = marDate.m || raw.marriageMonthLoc || '';
  const marriageDayLoc = marDate.d || raw.marriageDayLoc || '';
  const marriageDateBs = extra.marriageDateBs || raw.marriageDateBs || [marriageYearLoc, marriageMonthLoc, marriageDayLoc].filter(Boolean).join('-');

  // Sanity guard: never allow grandfather name to accidentally duplicate father's own name
  const gfSameAsFather = raw.gfatherFnameLoc && raw.fatherFnameLoc
    && String(raw.gfatherFnameLoc).trim() === String(raw.fatherFnameLoc).trim()
    && String(raw.gfatherLnameLoc || '').trim() === String(raw.fatherLnameLoc || '').trim();

  const todayBs = todayBsApprox();
  return {
    serviceType: isBacklog ? 'birth_copy' : 'birth_registration',
    applicationDateBs: `${todayBs.year}/${todayBs.month}/${todayBs.day}`,
    isDonidcr: true,
    isBacklog: Boolean(isBacklog || raw.isBacklog),
    oldRegFormNo: extra.oldRegFormNo || raw.oldRegFormNo || '',
    regdtYearLoc,
    regdtMonthLoc,
    regdtDayLoc,
    oldRegDateBs: extra.oldRegDateBs || [regdtYearLoc, regdtMonthLoc, regdtDayLoc].filter(Boolean).join('-'),
    backlogFiscalYear,
    vdcSecretaryFnameLoc: raw.vdcSecretaryFnameLoc || '',
    vdcSecretaryMnameLoc: raw.vdcSecretaryMnameLoc || '',
    vdcSecretaryLnameLoc: raw.vdcSecretaryLnameLoc || '',
    vdcSecretaryFnameEng: raw.vdcSecretaryFnameEng || '',
    vdcSecretaryMnameEng: raw.vdcSecretaryMnameEng || '',
    vdcSecretaryLnameEng: raw.vdcSecretaryLnameEng || '',
    fullNameNp: [firstNameLoc, middleNameLoc, lastNameLoc].filter(Boolean).join(' '),
    fullNameEn: [firstNameEng, middleNameEng, lastNameEng].filter(Boolean).join(' '),
    citizenshipNo: raw.fatherCtzNo || raw.motherCtzNo || '',
    phone: userHints.phone || '',
    // DONIDCR Birth Registration compulsory fields
    firstNameLoc,
    middleNameLoc,
    lastNameLoc,
    firstNameEng,
    middleNameEng,
    lastNameEng,
    birthYearLoc: childDob.y || raw.birthYearLoc || '',
    birthMonthLoc: childDob.m || raw.birthMonthLoc || '',
    birthDayLoc: childDob.d || raw.birthDayLoc || '',
    genderNp: extra.childGender || raw.genderNp || 'पुरूष',
    casteNp: raw.casteNp || demo.casteNp || 'कोइरी/कुशवाहा',
    casteCd: raw.casteCd || demo.casteCd || '0',
    birthSiteNp,
    hospitalNameLoc: raw.hospitalNameLoc || 'नेपाल',
    hospitalNameEng: raw.hospitalNameEng || 'Nepal',
    birthHelperNp,
    birthProcessNp: extra.birthProcess || raw.birthProcessNp || 'सामान्य',
    birthTypeNp: 'एकल',
    // Grandfather (prioritize user-typed grandfatherNameNp over AI; guarded against father-name duplication)
    gfatherFnameLoc: gfNp.first || (gfSameAsFather ? '' : (raw.gfatherFnameLoc || '')),
    gfatherMnameLoc: gfNp.first ? gfNp.middle : (gfSameAsFather ? '' : (raw.gfatherMnameLoc || '')),
    gfatherLnameLoc: gfNp.first ? gfNp.last : (gfSameAsFather ? '' : (raw.gfatherLnameLoc || '')),
    gfatherFnameEng: gfSameAsFather ? '' : (raw.gfatherFnameEng || ''),
    gfatherMnameEng: gfSameAsFather ? '' : (raw.gfatherMnameEng || ''),
    gfatherLnameEng: gfSameAsFather ? '' : (raw.gfatherLnameEng || ''),
    // Father (prioritize user-typed fatherFullNameNp/En if citizenship wasn't available)
    fatherFnameLoc: fatherNp.first || raw.fatherFnameLoc || '',
    fatherMnameLoc: fatherNp.first ? fatherNp.middle : (raw.fatherMnameLoc || ''),
    fatherLnameLoc: fatherNp.first ? fatherNp.last : (raw.fatherLnameLoc || ''),
    fatherFnameEng: fatherEn.first || raw.fatherFnameEng || '',
    fatherMnameEng: fatherEn.first ? fatherEn.middle : (raw.fatherMnameEng || ''),
    fatherLnameEng: fatherEn.first ? fatherEn.last : (raw.fatherLnameEng || ''),
    fatherDobYearLoc: raw.fatherDobYearLoc || '',
    fatherDobMonthLoc: raw.fatherDobMonthLoc || '',
    fatherDobDayLoc: raw.fatherDobDayLoc || '',
    fatherEducationNp: extra.fatherEducationNp || 'साक्षर',
    fatherReligionNp: extra.religionNp || raw.religionNp || demo.religionNp || 'हिन्दू',
    fatherCasteNp: raw.casteNp || demo.casteNp || 'कोइरी/कुशवाहा',
    fatherCtzNo: extra.fatherCtzNo || raw.fatherCtzNo || '',
    fatherCtzIssueYearLoc: faCtzDt.y || raw.fatherCtzIssueYearLoc || '',
    fatherCtzIssueMonthLoc: faCtzDt.m || raw.fatherCtzIssueMonthLoc || '',
    fatherCtzIssueDayLoc: faCtzDt.d || raw.fatherCtzIssueDayLoc || '',
    fatherCtzIssueDistrictNp: extra.fatherCtzIssueDistrictNp || raw.fatherCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी',
    // Mother (prioritize user-typed motherFullNameNp/En if citizenship wasn't available)
    motherFnameLoc: motherNp.first || raw.motherFnameLoc || '',
    motherMnameLoc: motherNp.first ? motherNp.middle : (raw.motherMnameLoc || ''),
    motherLnameLoc: motherNp.first ? motherNp.last : (raw.motherLnameLoc || ''),
    motherFnameEng: motherEn.first || raw.motherFnameEng || '',
    motherMnameEng: motherEn.first ? motherEn.middle : (raw.motherMnameEng || ''),
    motherLnameEng: motherEn.first ? motherEn.last : (raw.motherLnameEng || ''),
    motherDobYearLoc: raw.motherDobYearLoc || '',
    motherDobMonthLoc: raw.motherDobMonthLoc || '',
    motherDobDayLoc: raw.motherDobDayLoc || '',
    motherEducationNp: extra.motherEducationNp || 'साक्षर',
    motherReligionNp: extra.religionNp || raw.religionNp || demo.religionNp || 'हिन्दू',
    motherCasteNp: raw.casteNp || demo.casteNp || 'कोइरी/कुशवाहा',
    motherCtzNo: extra.motherCtzNo || raw.motherCtzNo || '',
    motherCtzIssueYearLoc: moCtzDt.y || raw.motherCtzIssueYearLoc || '',
    motherCtzIssueMonthLoc: moCtzDt.m || raw.motherCtzIssueMonthLoc || '',
    motherCtzIssueDayLoc: moCtzDt.d || raw.motherCtzIssueDayLoc || '',
    motherCtzIssueDistrictNp: extra.motherCtzIssueDistrictNp || raw.motherCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी',
    // Parents' Marriage (Optional — populated if marriage cert uploaded or typed)
    marriageRegNo,
    marriageDateBs,
    marriageYearLoc,
    marriageMonthLoc,
    marriageDayLoc,
    // Informant
    informantRole: raw.informantRole || extra.informantRole || 'बाबु',
    // Keep client inputs visible
    childFullNameNp: extra.childFullNameNp || [firstNameLoc, middleNameLoc, lastNameLoc].filter(Boolean).join(' '),
    childFullNameEn: extra.childFullNameEn || [firstNameEng, middleNameEng, lastNameEng].filter(Boolean).join(' '),
    childDobBs: extra.childDobBs || [childDob.y || raw.birthYearLoc, childDob.m || raw.birthMonthLoc, childDob.d || raw.birthDayLoc].filter(Boolean).join('-'),
    religionNp: extra.religionNp || raw.religionNp || demo.religionNp || 'हिन्दू',
    confidenceNotes: raw.confidenceNotes || (demoMode
      ? (isBacklog
        ? 'Demo Backlog Birth Copy (Is BackLog checked) — click "⚡ Auto-Fill Birth (Review)" or "🚀 1-Click Birth Register"!'
        : 'Demo Birth Registration data — click "⚡ Auto-Fill Birth (Review)" or "🚀 1-Click Birth Register"!')
      : ''),
    staffInsights: raw.staffInsights || {
      summaryNp: `${[firstNameLoc, middleNameLoc, lastNameLoc].filter(Boolean).join(' ') || 'बच्चा'} — ${isBacklog ? `पुरानो दर्ता नं. ${extra.oldRegFormNo || raw.oldRegFormNo || '—'}` : 'नयाँ जन्म दर्ता'}`,
      criticalFlags: [],
      documentQuality: demoMode ? 'good' : 'fair',
      recommendedAction: 'विवरण जाँच गरी 1-Click Birth Register वा Auto-Fill Birth थिच्नुहोस् ।'
    },
    demoMode
  };
}

function getDemoBirthCopy(userHints = {}, settings = {}) {
  return buildBirthRegistrationData({
    isBacklog: true,
    oldRegFormNo: '200',
    regdtYearLoc: '2074',
    regdtMonthLoc: '10',
    regdtDayLoc: '17',
    backlogFiscalYear: '2074/75',
    vdcSecretaryFnameLoc: 'मेघराज',
    vdcSecretaryLnameLoc: 'भट्टराई',
    vdcSecretaryFnameEng: 'Meghraj',
    vdcSecretaryLnameEng: 'Bhattarai',
    informantRole: 'आमा',
    firstNameLoc: 'अरबाज',
    lastNameLoc: 'खान',
    firstNameEng: 'Arbaj',
    lastNameEng: 'Khan',
    birthYearLoc: '2062',
    birthMonthLoc: '10',
    birthDayLoc: '05',
    genderNp: 'पुरूष',
    casteNp: 'मुस्लिम',
    religionNp: 'ईस्लाम',
    birthSiteNp: 'घर',
    birthHelperNp: 'परिवार सदस्य',
    gfatherFnameLoc: 'तकदीर',
    gfatherLnameLoc: 'खां',
    gfatherFnameEng: 'Takdir',
    gfatherLnameEng: 'Khan',
    fatherFnameLoc: 'जलाउदिन',
    fatherLnameLoc: 'खां',
    fatherFnameEng: 'Jalauddin',
    fatherLnameEng: 'Khan',
    fatherDobYearLoc: '2032',
    fatherDobMonthLoc: '01',
    fatherDobDayLoc: '01',
    fatherCtzNo: '1564442/2461',
    fatherCtzIssueYearLoc: '2044',
    fatherCtzIssueMonthLoc: '10',
    fatherCtzIssueDayLoc: '06',
    fatherCtzIssueDistrictNp: 'सप्तरी',
    motherFnameLoc: 'सन्जीदा',
    motherLnameLoc: 'खातुन',
    motherFnameEng: 'Sanjida',
    motherLnameEng: 'Khatun',
    motherDobYearLoc: '2027',
    motherDobMonthLoc: '02',
    motherDobDayLoc: '01',
    motherCtzNo: '446/1830',
    motherCtzIssueYearLoc: '2045',
    motherCtzIssueMonthLoc: '02',
    motherCtzIssueDayLoc: '01',
    motherCtzIssueDistrictNp: 'सुनसरी'
  }, userHints, settings, true, true);
}

function getDemoBirthRegistration(userHints = {}, settings = {}) {
  return buildBirthRegistrationData({
    firstNameLoc: 'आरव',
    lastNameLoc: 'मेहता',
    firstNameEng: 'Aarav',
    lastNameEng: 'Mehta',
    birthYearLoc: '2083',
    birthMonthLoc: '05',
    birthDayLoc: '12',
    genderNp: 'पुरूष',
    casteNp: 'कोइरी/कुशवाहा',
    birthSiteNp: 'अस्पताल',
    hospitalNameLoc: 'इनरुवा अस्पताल',
    hospitalNameEng: 'Inaruwa Hospital',
    birthHelperNp: 'डाक्टर',
    birthProcessNp: 'सामान्य',
    gfatherFnameLoc: 'भरत',
    gfatherLnameLoc: 'मेहता',
    gfatherFnameEng: 'Bharat',
    gfatherLnameEng: 'Mehta',
    fatherFnameLoc: 'राम',
    fatherMnameLoc: 'सेवक',
    fatherLnameLoc: 'मेहता',
    fatherFnameEng: 'Ram',
    fatherMnameEng: 'Sebak',
    fatherLnameEng: 'Mehta',
    fatherDobYearLoc: '2055',
    fatherDobMonthLoc: '01',
    fatherDobDayLoc: '05',
    fatherCtzNo: '10-01-75-12345',
    fatherCtzIssueYearLoc: '2075',
    fatherCtzIssueMonthLoc: '11',
    fatherCtzIssueDayLoc: '11',
    fatherCtzIssueDistrictNp: 'सुनसरी',
    motherFnameLoc: 'सीता',
    motherMnameLoc: 'देवी',
    motherLnameLoc: 'मेहता',
    motherFnameEng: 'Sita',
    motherMnameEng: 'Devi',
    motherLnameEng: 'Mehta',
    motherDobYearLoc: '2058',
    motherDobMonthLoc: '03',
    motherDobDayLoc: '15',
    motherCtzNo: '10-01-77-54321',
    motherCtzIssueYearLoc: '2077',
    motherCtzIssueMonthLoc: '04',
    motherCtzIssueDayLoc: '20',
    motherCtzIssueDistrictNp: 'सुनसरी',
    religionNp: 'हिन्दू'
  }, userHints, settings, true);
}

function mergeOfficeAndHints(base, userHints = {}, settings = {}) {
  const extra = userHints.extraInputs || {};
  const userDob = splitBsDate(extra.dobBs);
  return {
    ...base,
    serviceType: userHints.serviceType || base.serviceType || 'citizenship_copy',
    phone: userHints.phone || base.phone || '',
    reason: extra.reason || userHints.reason || base.reason || 'हराएको',
    // Always prioritize user-typed core fields over AI OCR when provided
    fullNameNp: extra.fullNameNp || base.fullNameNp || '',
    fullNameEn: extra.fullNameEn || base.fullNameEn || '',
    citizenshipNo: extra.citizenshipNo || base.citizenshipNo || '',
    dobBsYear: userDob.y || base.dobBsYear || '',
    dobBsMonth: userDob.m || base.dobBsMonth || '',
    dobBsDay: userDob.d || base.dobBsDay || '',
    // Service-specific client inputs
    grandfatherNameNp: extra.grandfatherNameNp || base.grandfatherNameNp || '',
    grandfatherNameEn: extra.grandfatherNameEn || base.grandfatherNameEn || '',
    formerWardNp: extra.formerWardNp || base.formerWardNp || '',
    livingSinceBs: extra.livingSinceBs || base.livingSinceBs || '',
    addressedToNp: extra.addressedToNp || base.addressedToNp || '',
    purposeDetailNp: extra.purposeDetailNp || base.purposeDetailNp || '',
    targetOfficeNp: extra.targetOfficeNp || base.targetOfficeNp || '',
    patientRelationNp: extra.patientRelationNp || base.patientRelationNp || '',
    meterTypeNp: extra.meterTypeNp || base.meterTypeNp || 'घरायसी विद्युत मिटर',
    kittaNo: extra.kittaNo || base.kittaNo || '',
    otherDocNameNp: extra.otherDocNameNp || base.otherDocNameNp || '',
    otherDocTypeNp: extra.otherDocTypeNp || base.otherDocTypeNp || '',
    spouseNameNp: extra.spouseNameNp || base.spouseNameNp || base.spouseNameAddressNp || '',
    spouseFatherNp: extra.spouseFatherNp || base.spouseFatherNp || '',
    marriageDateBs: extra.marriageDateBs || base.marriageDateBs || '',
    nidNo: extra.nidNo || base.nidNo || '',
    passportNo: extra.passportNo || base.passportNo || '',
    formerWardEn: extra.formerWardEn || base.formerWardEn || '',
    applicantTitle: extra.applicantTitle || base.applicantTitle || '',
    familyMembersEn: extra.familyMembersEn || base.familyMembersEn || '',
    // Ward office & letterhead metadata
    fiscalYearNp: settings.fiscalYearNp || '२०८३/०८४',
    dispatchNoNp: base.dispatchNoNp || '',
    municipalityNameNp: settings.municipalityNameNp || 'इनरुवा नगरपालिका',
    municipalityNameEn: settings.municipalityNameEn || 'INARUWA MUNICIPALITY',
    wardNoNp: settings.wardNoNp || '२',
    wardNoEn: settings.wardNoEn || '2',
    provinceNameNp: settings.provinceNameNp || 'कोशी प्रदेश, नेपाल',
    provinceNameEn: settings.provinceNameEn || 'Koshi Province, Nepal',
    usePreprintedLetterhead: Boolean(settings.usePreprintedLetterhead),
    applicationDateBs: (() => {
      const cfg = String(settings.defaultApplicationDateBs || '').trim();
      if (cfg && cfg !== '2083/08/22') return cfg;
      const t = todayBsApprox();
      return `${t.year}/${t.month}/${t.day}`;
    })(),
    applicationDateAd: new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }),
    officeNameNp: settings.officeNameNp || 'जिल्ला प्रशासन कार्यालय',
    officeDistrictNp: settings.officeDistrictNp || base.issueDistrictNp || 'सुनसरी',
    wardChairNameNp: settings.wardChairNameNp || 'विश्वनाथ ठाकुर',
    wardChairNameEn: settings.wardChairNameEn || 'Bishwanath Thakur',
    wardChairTitleNp: settings.wardChairTitleNp || 'वडा अध्यक्ष',
    wardChairTitleEn: settings.wardChairTitleEn || 'Ward Chairperson'
  };
}

function getDemoExtraction(userHints = {}, settings = {}) {
  return mergeOfficeAndHints({
    citizenshipNo: '75729/76729',
    issueDateBs: '2059/11/11',
    issueDistrictNp: settings.officeDistrictNp || 'सुनसरी',
    citizenshipTypeNp: 'वंशज',
    fullNameNp: 'राम सेवक मेहता',
    fullNameEn: 'RAM SEBAK MEHTA',
    genderNp: 'पुरुष',
    genderEn: 'Male',
    birthDistrictNp: 'सुनसरी',
    birthMunicipalityWardNp: 'इनरुवा-8',
    birthPlaceEn: 'SUNSARI, INARUWA-8',
    permDistrictNp: 'सुनसरी',
    permMunicipalityNp: 'इनरुवा नगरपालिका',
    permWardNp: '2',
    permDistrictEn: 'SUNSARI',
    permMunicipalityEn: 'INARUWA',
    permWardEn: '2',
    dobBsYear: '2040',
    dobBsMonth: '01',
    dobBsDay: '05',
    dobAdYear: '',
    dobAdMonth: '',
    dobAdDay: '',
    fatherNameAddressNp: 'भरत मेहता',
    fatherNameEn: 'Bharat Mehta',
    fatherCitTypeNp: '',
    motherNameAddressNp: '',
    motherNameEn: '',
    motherCitTypeNp: '',
    spouseNameAddressNp: '',
    spouseCitTypeNp: '',
    relationLabelNp: 'छोरा',
    ageYears: '42',
    confidenceNotes: 'Demo Mode active (no API key configured). Add a Gemini or OpenAI API key in Settings to extract real data from uploaded citizenship photos.',
    demoMode: true
  }, userHints, settings);
}

function normalizeExtracted(raw, userHints = {}, settings = {}) {
  return mergeOfficeAndHints({
    citizenshipNo: raw.citizenshipNo || '',
    issueDateBs: raw.issueDateBs || '',
    issueDistrictNp: raw.issueDistrictNp || settings.officeDistrictNp || 'सुनसरी',
    citizenshipTypeNp: raw.citizenshipTypeNp || 'वंशज',
    fullNameNp: raw.fullNameNp || '',
    fullNameEn: (raw.fullNameEn || '').toUpperCase(),
    genderNp: raw.genderNp || 'पुरुष',
    genderEn: raw.genderEn || 'Male',
    birthDistrictNp: raw.birthDistrictNp || '',
    birthMunicipalityWardNp: raw.birthMunicipalityWardNp || '',
    birthPlaceEn: (raw.birthPlaceEn || '').toUpperCase(),
    permDistrictNp: raw.permDistrictNp || '',
    permMunicipalityNp: raw.permMunicipalityNp || '',
    permWardNp: raw.permWardNp || '',
    permDistrictEn: (raw.permDistrictEn || '').toUpperCase(),
    permMunicipalityEn: (raw.permMunicipalityEn || '').toUpperCase(),
    permWardEn: raw.permWardEn || raw.permWardNp || '',
    dobBsYear: raw.dobBsYear || '',
    dobBsMonth: raw.dobBsMonth || '',
    dobBsDay: raw.dobBsDay || '',
    dobAdYear: raw.dobAdYear || '',
    dobAdMonth: raw.dobAdMonth || '',
    dobAdDay: raw.dobAdDay || '',
    fatherNameAddressNp: raw.fatherNameAddressNp || '',
    fatherNameEn: raw.fatherNameEn || '',
    fatherCitTypeNp: raw.fatherCitTypeNp || '',
    motherNameAddressNp: raw.motherNameAddressNp || '',
    motherNameEn: raw.motherNameEn || '',
    motherCitTypeNp: raw.motherCitTypeNp || '',
    spouseNameAddressNp: raw.spouseNameAddressNp || '',
    spouseCitTypeNp: raw.spouseCitTypeNp || '',
    relationLabelNp: (() => {
      const isFem = /महिला|female|^f$/i.test(String(raw.genderNp || raw.genderEn || '').trim());
      const hasSpouse = Boolean(String(raw.spouseNameAddressNp || raw.spouseNameNp || '').trim());
      const r = String(raw.relationLabelNp || '').trim();
      if (isFem) {
        if (hasSpouse && (!r || r === 'छोरा' || r === 'छोरी')) return 'पत्नी';
        if (!r || r === 'छोरा') return 'छोरी';
        return r;
      }
      return (!r || r === 'छोरी' || r === 'पत्नी') ? 'छोरा' : r;
    })(),
    ageYears: raw.ageYears || '',
    kittaNo: raw.kittaNo || '',
    purposeDetailNp: raw.purposeDetailNp || '',
    targetOfficeNp: raw.targetOfficeNp || '',
    otherDocNameNp: raw.otherDocNameNp || '',
    otherDocTypeNp: raw.otherDocTypeNp || '',
    spouseNameNp: raw.spouseNameNp || '',
    spouseFatherNp: raw.spouseFatherNp || '',
    nidNo: raw.nidNo || '',
    confidenceNotes: raw.confidenceNotes || '',
    staffInsights: raw.staffInsights || null,
    demoMode: false
  }, userHints, settings);
}

function parseJsonFromModelText(text) {
  const cleaned = text.trim().replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '');
  return JSON.parse(cleaned);
}

async function analyzeWithGemini(imagePaths, settings, promptText = EXTRACTION_PROMPT) {
  const apiKey = settings.geminiApiKey.trim();
  const configuredModel = (settings.geminiModel || '').trim();
  const model = configuredModel || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const parts = [{ text: promptText }];
  for (const imgPath of imagePaths) {
    parts.push({
      inline_data: {
        mime_type: getMimeType(imgPath),
        data: fileToBase64(imgPath)
      }
    });
  }

  const resp = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json'
      }
    })
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Gemini API error (${resp.status}): ${errText.slice(0, 300)}`);
  }

  const json = await resp.json();
  const text = json?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new Error('Gemini API returned an empty response.');
  }
  return parseJsonFromModelText(text);
}

async function analyzeWithOpenAI(imagePaths, settings, promptText = EXTRACTION_PROMPT) {
  const apiKey = settings.openaiApiKey.trim();
  const model = settings.openaiModel || 'gpt-4o';

  const content = [{ type: 'text', text: promptText }];
  for (const imgPath of imagePaths) {
    const mime = getMimeType(imgPath);
    const b64 = fileToBase64(imgPath);
    content.push({
      type: 'image_url',
      image_url: { url: `data:${mime};base64,${b64}` }
    });
  }

  const resp = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model,
      temperature: 0.1,
      response_format: { type: 'json_object' },
      messages: [{ role: 'user', content }]
    })
  });

  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`OpenAI API error (${resp.status}): ${errText.slice(0, 300)}`);
  }

  const json = await resp.json();
  const text = json?.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error('OpenAI API returned an empty response.');
  }
  return parseJsonFromModelText(text);
}

function buildMarriageRegistrationData(raw = {}, userHints = {}, settings = {}, demoMode = false) {
  const extra = userHints.extraInputs || {};
  const marDate = splitBsDate(extra.marriageDateBs || raw.marriageDateBs);
  const oldRegDate = splitBsDate(extra.oldRegDateBs);
  const regdtYearLoc = oldRegDate.y || raw.regdtYearLoc || '';
  const regdtMonthLoc = oldRegDate.m || raw.regdtMonthLoc || '';
  const regdtDayLoc = oldRegDate.d || raw.regdtDayLoc || '';
  const isBacklog = Boolean(raw.isBacklog || extra.isBacklog || extra.oldRegFormNo || raw.oldRegFormNo);
  const backlogFiscalYear = raw.backlogFiscalYear || (isBacklog ? computeFiscalYearFromBs(regdtYearLoc, regdtMonthLoc) : '');
  const husFullNp = [raw.husbandFnameLoc, raw.husbandMnameLoc, raw.husbandLnameLoc].filter(Boolean).join(' ');
  const wifeFullNp = [raw.wifeFnameLoc, raw.wifeMnameLoc, raw.wifeLnameLoc].filter(Boolean).join(' ');
  const husFullEn = [raw.husbandFnameEng, raw.husbandMnameEng, raw.husbandLnameEng].filter(Boolean).join(' ');
  const wifeFullEn = [raw.wifeFnameEng, raw.wifeMnameEng, raw.wifeLnameEng].filter(Boolean).join(' ');
  const demo = inferDemographics(raw.husbandLnameEng || raw.husbandLnameLoc, 'husband');

  const todayBs = todayBsApprox();
  return {
    serviceType: 'marriage_registration',
    applicationDateBs: `${todayBs.year}/${todayBs.month}/${todayBs.day}`,
    isDonidcr: true,
    isBacklog,
    oldRegFormNo: extra.oldRegFormNo || raw.oldRegFormNo || '',
    backlogFiscalYear,
    regdtYearLoc,
    regdtMonthLoc,
    regdtDayLoc,
    vdcSecretaryFnameLoc: raw.vdcSecretaryFnameLoc || '',
    vdcSecretaryMnameLoc: raw.vdcSecretaryMnameLoc || '',
    vdcSecretaryLnameLoc: raw.vdcSecretaryLnameLoc || '',
    vdcSecretaryFnameEng: raw.vdcSecretaryFnameEng || '',
    vdcSecretaryMnameEng: raw.vdcSecretaryMnameEng || '',
    vdcSecretaryLnameEng: raw.vdcSecretaryLnameEng || '',
    fullNameNp: [husFullNp, wifeFullNp].filter(Boolean).join(' र '),
    fullNameEn: [husFullEn, wifeFullEn].filter(Boolean).join(' & '),
    citizenshipNo: raw.husbandCtzNo || raw.wifeCtzNo || '',
    phone: userHints.phone || '',
    marriageDateBs: extra.marriageDateBs || raw.marriageDateBs || '',
    marriageYrLoc: marDate.y || raw.marriageYrLoc || '',
    marriageMonLoc: marDate.m || raw.marriageMonLoc || '',
    marriageDayLoc: marDate.d || raw.marriageDayLoc || '',
    // Place of marriage defaults to the bride's (girl's) address in Nepal
    marriageDistrictNp: extra.marriageDistrictNp || raw.marriageDistrictNp || raw.wifeDistrictNp || raw.wifeCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी',
    marriageMunicipalityNp: extra.marriageMunicipalityNp || raw.marriageMunicipalityNp || raw.wifeMunicipalityNp || '',
    marriageWardNo: extra.marriageWardNo || raw.marriageWardNo || raw.wifeWardNo || '',
    marriageVillageLoc: extra.marriageVillageLoc || raw.marriageVillageLoc || raw.wifeToleNp || [raw.wifeMunicipalityNp, raw.wifeWardNo].filter(Boolean).join('-') || '',
    marriageVillage: raw.marriageVillage || raw.wifeToleEn || '',
    wifeDistrictNp: raw.wifeDistrictNp || raw.wifeCtzIssueDistrictNp || '',
    wifeMunicipalityNp: raw.wifeMunicipalityNp || '',
    wifeWardNo: raw.wifeWardNo || '',
    wifeToleNp: raw.wifeToleNp || '',
    wifeToleEn: raw.wifeToleEn || '',
    religionNp: demo.religionNp || 'हिन्दू',
    applicantWho: extra.applicantWho || 'husband',
    // Husband
    husbandBirthId: extra.husbandBirthId || raw.husbandBirthId || '',
    husbandFnameLoc: raw.husbandFnameLoc || '',
    husbandMnameLoc: raw.husbandMnameLoc || '',
    husbandLnameLoc: raw.husbandLnameLoc || '',
    husbandFnameEng: raw.husbandFnameEng || '',
    husbandMnameEng: raw.husbandMnameEng || '',
    husbandLnameEng: raw.husbandLnameEng || '',
    husbandDobYearLoc: raw.husbandDobYearLoc || '',
    husbandDobMonthLoc: raw.husbandDobMonthLoc || '',
    husbandDobDayLoc: raw.husbandDobDayLoc || '',
    husbandCtzNo: raw.husbandCtzNo || '',
    husbandCtzIssueYearLoc: raw.husbandCtzIssueYearLoc || '',
    husbandCtzIssueMonthLoc: raw.husbandCtzIssueMonthLoc || '',
    husbandCtzIssueDayLoc: raw.husbandCtzIssueDayLoc || '',
    husbandCtzIssueDistrictNp: raw.husbandCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी',
    husbandFatherFnameLoc: raw.husbandFatherFnameLoc || '',
    husbandFatherMnameLoc: raw.husbandFatherMnameLoc || '',
    husbandFatherLnameLoc: raw.husbandFatherLnameLoc || '',
    husbandFatherFnameEng: raw.husbandFatherFnameEng || '',
    husbandFatherMnameEng: raw.husbandFatherMnameEng || '',
    husbandFatherLnameEng: raw.husbandFatherLnameEng || '',
    husbandMotherFnameLoc: raw.husbandMotherFnameLoc || '',
    husbandMotherMnameLoc: raw.husbandMotherMnameLoc || '',
    husbandMotherLnameLoc: raw.husbandMotherLnameLoc || '',
    husbandMotherFnameEng: raw.husbandMotherFnameEng || '',
    husbandMotherMnameEng: raw.husbandMotherMnameEng || '',
    husbandMotherLnameEng: raw.husbandMotherLnameEng || '',
    // Wife
    wifeBirthId: extra.wifeBirthId || raw.wifeBirthId || '',
    wifeFnameLoc: raw.wifeFnameLoc || '',
    wifeMnameLoc: raw.wifeMnameLoc || '',
    wifeLnameLoc: raw.wifeLnameLoc || '',
    wifeFnameEng: raw.wifeFnameEng || '',
    wifeMnameEng: raw.wifeMnameEng || '',
    wifeLnameEng: raw.wifeLnameEng || '',
    wifeDobYearLoc: raw.wifeDobYearLoc || '',
    wifeDobMonthLoc: raw.wifeDobMonthLoc || '',
    wifeDobDayLoc: raw.wifeDobDayLoc || '',
    wifeCtzNo: raw.wifeCtzNo || '',
    wifeCtzIssueYearLoc: raw.wifeCtzIssueYearLoc || '',
    wifeCtzIssueMonthLoc: raw.wifeCtzIssueMonthLoc || '',
    wifeCtzIssueDayLoc: raw.wifeCtzIssueDayLoc || '',
    wifeCtzIssueDistrictNp: raw.wifeCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी',
    wifeFatherFnameLoc: raw.wifeFatherFnameLoc || '',
    wifeFatherMnameLoc: raw.wifeFatherMnameLoc || '',
    wifeFatherLnameLoc: raw.wifeFatherLnameLoc || '',
    wifeFatherFnameEng: raw.wifeFatherFnameEng || '',
    wifeFatherMnameEng: raw.wifeFatherMnameEng || '',
    wifeFatherLnameEng: raw.wifeFatherLnameEng || '',
    wifeMotherFnameLoc: raw.wifeMotherFnameLoc || '',
    wifeMotherMnameLoc: raw.wifeMotherMnameLoc || '',
    wifeMotherLnameLoc: raw.wifeMotherLnameLoc || '',
    wifeMotherFnameEng: raw.wifeMotherFnameEng || '',
    wifeMotherMnameEng: raw.wifeMotherMnameEng || '',
    wifeMotherLnameEng: raw.wifeMotherLnameEng || '',
    confidenceNotes: raw.confidenceNotes || (demoMode ? 'Demo Marriage Registration data — click "💍 Auto-Fill Marriage (DONIDCR)" to test!' : ''),
    staffInsights: raw.staffInsights || {
      summaryNp: `${[husFullNp, wifeFullNp].filter(Boolean).join(' र ') || 'विवाह दर्ता'} — मिति ${extra.marriageDateBs || raw.marriageDateBs || '—'}`,
      criticalFlags: [],
      documentQuality: demoMode ? 'good' : 'fair',
      recommendedAction: 'विवरण जाँच गरी Auto-Fill Marriage थिच्नुहोस् ।'
    },
    demoMode
  };
}

function getDemoMarriageRegistration(userHints = {}, settings = {}) {
  return buildMarriageRegistrationData({
    marriageDateBs: '2082-11-15',
    marriageVillageLoc: 'इनरुवा-२',
    marriageVillage: 'Inaruwa-2',
    husbandFnameLoc: 'रमेश',
    husbandLnameLoc: 'पोखरेल',
    husbandFnameEng: 'Ramesh',
    husbandLnameEng: 'Pokharel',
    husbandDobYearLoc: '2054',
    husbandDobMonthLoc: '05',
    husbandDobDayLoc: '18',
    husbandCtzNo: '10-01-72-04512',
    husbandCtzIssueYearLoc: '2072',
    husbandCtzIssueMonthLoc: '03',
    husbandCtzIssueDayLoc: '22',
    husbandCtzIssueDistrictNp: 'सुनसरी',
    husbandFatherFnameLoc: 'हरि',
    husbandFatherLnameLoc: 'पोखरेल',
    husbandFatherFnameEng: 'Hari',
    husbandFatherLnameEng: 'Pokharel',
    wifeFnameLoc: 'सुनिता',
    wifeLnameLoc: 'पोखरेल',
    wifeFnameEng: 'Sunita',
    wifeLnameEng: 'Pokharel',
    wifeDobYearLoc: '2057',
    wifeDobMonthLoc: '09',
    wifeDobDayLoc: '05',
    wifeCtzNo: '10-01-75-08821',
    wifeCtzIssueYearLoc: '2075',
    wifeCtzIssueMonthLoc: '11',
    wifeCtzIssueDayLoc: '15',
    wifeCtzIssueDistrictNp: 'सुनसरी',
    wifeFatherFnameLoc: 'कृष्ण',
    wifeFatherLnameLoc: 'अधिकारी',
    wifeFatherFnameEng: 'Krishna',
    wifeFatherLnameEng: 'Adhikari'
  }, userHints, settings, true);
}

const MIGRATION_REGISTRATION_PROMPT = `You are a precision OCR assistant for a Nepal Ward Office handling DONIDCR Migration Registration (बसाइँ सराइ दर्ता).
You are given photo(s) of the Household Head's (परिवार मूली / आवेदक) Nepali Citizenship Certificate (front/back) and optionally a Lalpurja or old Migration Certificate.
Extract all fields accurately in BOTH Nepali Unicode (Devanagari) and Title Case English.
CRITICAL: ALL numeric fields (years, months, days, ward numbers, citizenship numbers) MUST use ASCII digits (0-9), NEVER Devanagari digits (०-९).
Return ONLY a valid JSON object matching this exact schema (use empty string "" if missing):
{
  "headFnameLoc": "",
  "headMnameLoc": "",
  "headLnameLoc": "",
  "headFnameEng": "",
  "headMnameEng": "",
  "headLnameEng": "",
  "headDobYearLoc": "",
  "headDobMonthLoc": "",
  "headDobDayLoc": "",
  "headGenderNp": "पुरूष",
  "headCtzNo": "",
  "headCtzIssueYearLoc": "",
  "headCtzIssueMonthLoc": "",
  "headCtzIssueDayLoc": "",
  "headCtzIssueDistrictNp": "",
  "headFatherFnameLoc": "",
  "headFatherLnameLoc": "",
  "headFatherFnameEng": "",
  "headFatherLnameEng": "",
  "headMotherFnameLoc": "",
  "headMotherFnameEng": "",
  "otherDistrictNp": "",
  "otherWardNo": "",
  "otherVillageLoc": "",
  "otherVillage": "",
  "confidenceNotes": "",
  "staffInsights": {
    "summaryNp": "१ वाक्यमा बसाइँ सराइको सारांश (नेपालीमा)",
    "criticalFlags": ["कुनै त्रुटि वा छुटेको विवरण भए मात्र"],
    "documentQuality": "good | fair | poor",
    "recommendedAction": "अर्को कदम (नेपालीमा)"
  }
}`;

function buildMigrationRegistrationData(raw = {}, userHints = {}, settings = {}, demoMode = false) {
  const extra = userHints.extraInputs || {};
  const headFullNp = [raw.headFnameLoc, raw.headMnameLoc, raw.headLnameLoc].filter(Boolean).join(' ');
  const headFullEn = [raw.headFnameEng, raw.headMnameEng, raw.headLnameEng].filter(Boolean).join(' ');
  const demo = inferDemographics(raw.headLnameEng || raw.headLnameLoc, 'head');

  return {
    serviceType: 'migration_registration',
    isDonidcr: true,
    fullNameNp: headFullNp,
    fullNameEn: headFullEn,
    citizenshipNo: raw.headCtzNo || '',
    phone: userHints.phone || '',
    migrateFrom: extra.migrateFrom || raw.migrateFrom || 'T',
    migrantReasonCd: extra.migrantReasonCd || raw.migrantReasonCd || '5',
    otherDistrictNp: extra.otherDistrictNp || raw.otherDistrictNp || settings.officeDistrictNp || 'सुनसरी',
    otherVdcMunCd: extra.otherVdcMunCd || raw.otherVdcMunCd || '10-102',
    otherWardNo: extra.otherWardNo || raw.otherWardNo || '1',
    otherVillageLoc: extra.otherVillageLoc || raw.otherVillageLoc || '',
    otherVillage: extra.otherVillage || raw.otherVillage || '',
    headBirthId: extra.headBirthId || raw.headBirthId || '',
    headFnameLoc: raw.headFnameLoc || '',
    headMnameLoc: raw.headMnameLoc || '',
    headLnameLoc: raw.headLnameLoc || '',
    headFnameEng: raw.headFnameEng || '',
    headMnameEng: raw.headMnameEng || '',
    headLnameEng: raw.headLnameEng || '',
    headDobYearLoc: raw.headDobYearLoc || '',
    headDobMonthLoc: raw.headDobMonthLoc || '',
    headDobDayLoc: raw.headDobDayLoc || '',
    headGenderNp: raw.headGenderNp || 'पुरूष',
    headCtzNo: raw.headCtzNo || '',
    headCtzIssueYearLoc: raw.headCtzIssueYearLoc || '',
    headCtzIssueMonthLoc: raw.headCtzIssueMonthLoc || '',
    headCtzIssueDayLoc: raw.headCtzIssueDayLoc || '',
    headCtzIssueDistrictNp: raw.headCtzIssueDistrictNp || settings.officeDistrictNp || 'सुनसरी',
    headFatherFnameLoc: raw.headFatherFnameLoc || '',
    headFatherLnameLoc: raw.headFatherLnameLoc || '',
    headFatherFnameEng: raw.headFatherFnameEng || '',
    headFatherLnameEng: raw.headFatherLnameEng || '',
    headMotherFnameLoc: raw.headMotherFnameLoc || '',
    headMotherFnameEng: raw.headMotherFnameEng || '',
    religionNp: demo.religionNp || 'हिन्दू',
    casteNp: demo.casteNp || '',
    confidenceNotes: raw.confidenceNotes || (demoMode ? 'Demo Migration Registration data — click "🚀 1-Click Migration Register" to test!' : ''),
    staffInsights: raw.staffInsights || {
      summaryNp: `${headFullNp || 'परिवार मूली'} — बसाइँ सराइ (${(extra.migrateFrom || 'T') === 'F' ? 'सरी आएको' : 'सरी जाने'})`,
      criticalFlags: [],
      documentQuality: demoMode ? 'good' : 'fair',
      recommendedAction: 'जिल्ला/वडा जाँच गरी 1-Click Migration Register थिच्नुहोस् ।'
    },
    demoMode
  };
}

function getDemoMigrationRegistration(userHints = {}, settings = {}) {
  return buildMigrationRegistrationData({
    migrateFrom: 'T',
    migrantReasonCd: '10',
    otherDistrictNp: 'सुनसरी',
    otherVdcMunCd: '10-101',
    otherWardNo: '5',
    otherVillageLoc: 'इटहरी-५',
    otherVillage: 'Itahari-5',
    headFnameLoc: 'दिपक',
    headLnameLoc: 'श्रेष्ठ',
    headFnameEng: 'Dipak',
    headLnameEng: 'Shrestha',
    headDobYearLoc: '2048',
    headDobMonthLoc: '04',
    headDobDayLoc: '12',
    headGenderNp: 'पुरूष',
    headCtzNo: '10-01-68-01234',
    headCtzIssueYearLoc: '2068',
    headCtzIssueMonthLoc: '02',
    headCtzIssueDayLoc: '15',
    headCtzIssueDistrictNp: 'सुनसरी',
    headFatherFnameLoc: 'नारायण',
    headFatherLnameLoc: 'श्रेष्ठ',
    headFatherFnameEng: 'Narayan',
    headFatherLnameEng: 'Shrestha',
    headMotherFnameLoc: 'कमला',
    headMotherFnameEng: 'Kamala'
  }, userHints, settings, true);
}

const ENGLISH_RELATIONSHIP_PROMPT = `You are a precision OCR assistant for Inaruwa Municipality Ward No. 2 Office (Sunsari, Koshi Province, Nepal) preparing an official English "Relationship Verification" (To Whom It May Concern) certificate.
You are given multiple document images:
- The Applicant's Nepali Citizenship Certificate (front/back), and optionally their National Identity Card (NID) and/or Passport.
- Family members' Nepali Citizenship Certificates AND/OR Birth Registration Certificates (जन्म दर्ता प्रमाण-पत्र) for children/members who do not have citizenship yet.

Extract ALL details accurately in clean English (Title Case for names, ASCII digits 0-9 for ALL numbers).
Rules:
1. Identify the Applicant (usually Image 1 / main citizenship) and determine their title ("Mr.", "Mrs.", or "Miss.") and gender ("Male" or "Female").
2. Extract the Applicant's Citizenship No., National ID No. (if shown), Passport No. (if shown), Grandfather's Name (English), Father's Name (English), Mother's Name (English), and Former Ward No. (e.g. "7" or "8" if their old citizenship says Ward No. 7 or 8 of Inaruwa; "" if already Ward 2 or not shown).
3. For EVERY person in the family (starting with Row 1 = Applicant, then Father, Mother, Wife/Husband, Sons, Daughters, Brothers, Sisters found in the uploaded Citizenship or Birth Registration documents):
   - Use their exact English name with honorific ("Mr.", "Mrs.", "Miss.").
   - Use their Citizenship Certificate No. OR (if they only have a Birth Registration Certificate) their Birth Registration No. (e.g. 13-digit DONIDCR ID like "2072042704293" or old Reg No.). If no document number is visible, use "-".
   - State their exact relationship to the Applicant: "Applicant", "Applicant's Father", "Applicant's Mother", "Applicant's Wife", "Applicant's Husband", "Applicant's Son", "Applicant's Daughter", "Applicant's Brother", "Applicant's Sister", etc.
   - Deduplicate: if a person appears in multiple photos (front + back), list them only ONCE.
4. Return ONLY a valid JSON object matching this exact schema:
{
  "applicantTitle": "Mr. | Mrs. | Miss.",
  "fullNameNp": "",
  "fullNameEn": "",
  "genderEn": "Male | Female",
  "citizenshipNo": "",
  "nidNo": "",
  "passportNo": "",
  "grandfatherNameEn": "",
  "fatherNameEn": "",
  "motherNameEn": "",
  "formerWardEn": "",
  "permMunicipalityEn": "Inaruwa",
  "permDistrictEn": "Sunsari",
  "permWardEn": "2",
  "familyMembers": [
    { "name": "Mr. ...", "docNo": "06-01-...", "relation": "Applicant" }
  ],
  "confidenceNotes": "",
  "staffInsights": {
    "summaryNp": "१ वाक्यमा आवेदक र कति जना परिवार सदस्यको कागजात भेटियो (नेपालीमा)",
    "criticalFlags": ["नाम/नाता नमिल्दो वा कुनै कागजात अस्पष्ट भए मात्र"],
    "documentQuality": "good | fair | poor",
    "recommendedAction": "विवरण र फोटो बक्स जाँच गरी सिधै प्रिन्ट गर्नुहोस् ।"
  }
}`;

const NEPALI_RELATIONSHIP_PROMPT = `You are a precision OCR assistant for Inaruwa Municipality Ward No. 2 Office (Sunsari, Koshi Province, Nepal) preparing an official Nepali "नाता प्रमाणित प्रमाण-पत्र" (Relationship Verification Certificate).
You are given multiple document images:
- The Applicant's Nepali Citizenship Certificate (front/back).
- Family members' Nepali Citizenship Certificates AND/OR Birth Registration Certificates (जन्म दर्ता प्रमाण-पत्र) for children/minors who do not have citizenship yet.

Extract ALL details accurately in clean Nepali (Devanagari script for names and relations; Nepali or ASCII digits for numbers).
Rules:
1. Identify the Applicant (usually Image 1 / main citizenship) and determine their gender ("पुरुष" or "महिला").
2. Extract the Applicant's Nepali Full Name, Citizenship No., Grandfather's Name (Nepali), Father's Name (Nepali), Mother's Name (Nepali), and Former Ward No. (साविक वडा नं., if shown on old citizenship; "" otherwise).
3. For EVERY person in the family (starting with Row 1 = Applicant, then Father, Mother, Wife/Husband, Sons, Daughters, Brothers, Sisters found in the uploaded documents):
   - Use their exact Nepali name (e.g. "सञ्जय यादव").
   - Use their Citizenship Certificate No. OR (if minor with Birth Registration) their Birth Registration No. If no document number is visible, use "-".
   - State their exact Nepali relationship to the Applicant: "आवेदक", "बुवा", "आमा", "श्रीमती", "श्रीमान्", "छोरा", "छोरी", "दाजु", "भाइ", "दिदी", "बहिनी", "हजुरबुवा", "हजुरआमा", "बुहारी", "नाति", "नातिनी", etc.
   - Deduplicate: if a person appears in multiple photos (front + back), list them only ONCE.
4. Return ONLY a valid JSON object matching this exact schema:
{
  "fullNameNp": "",
  "fullNameEn": "",
  "genderNp": "पुरुष | महिला",
  "citizenshipNo": "",
  "grandfatherNameNp": "",
  "fatherNameNp": "",
  "motherNameNp": "",
  "formerWardNp": "",
  "permMunicipalityNp": "इनरुवा नगरपालिका",
  "permDistrictNp": "सुनसरी",
  "permWardNp": "२",
  "familyMembers": [
    { "name": "सञ्जय यादव", "docNo": "061037/157672", "relation": "आवेदक" }
  ],
  "confidenceNotes": "",
  "staffInsights": {
    "summaryNp": "१ वाक्यमा आवेदक र कति जना परिवार सदस्यको कागजात भेटियो (नेपालीमा)",
    "criticalFlags": ["नाम/नाता नमिल्दो वा कुनै कागजात अस्पष्ट भए मात्र"],
    "documentQuality": "good | fair | poor",
    "recommendedAction": "नाम, ना.प्र.नं. र नाता जाँच गरी सिधै प्रिन्ट गर्नुहोस् ।"
  }
}`;

function deriveParentFromMembers(members, patterns) {
  for (const m of members || []) {
    const rel = String(m?.relation || '').toLowerCase();
    if (patterns.some((p) => rel.includes(p))) {
      return String(m.name || '').trim();
    }
  }
  return '';
}

function isMemberEntryComplete(m) {
  if (!m) return false;
  const hasName = Boolean(String(m.name || '').trim());
  const hasRel = Boolean(String(m.relation || '').trim());
  const hasDoc = Boolean(String(m.docNo || '').trim());
  if (!m.hasPhoto) return hasName; // photo-less minor/member never needs AI
  if (m.isMinor) return hasName && hasRel; // minor's Birth ID is optional
  return hasName && hasRel && hasDoc;
}

function buildDirectRelationshipMembers(extra = {}, isNep = false) {
  const members = [];
  const appName = String(extra.applicantName || '').trim();
  const appCtz = String(extra.applicantCitizenshipNo || '').trim();
  const structured = Array.isArray(extra.familyMembersStructured) ? extra.familyMembersStructured : [];

  if (appName) {
    members.push({
      name: appName,
      docNo: appCtz || '-',
      relation: isNep ? 'आवेदक' : 'Applicant'
    });
  }
  for (const m of structured) {
    if (!m || !String(m.name || '').trim()) continue;
    members.push({
      name: String(m.name).trim(),
      docNo: String(m.docNo || '').trim() || '-',
      relation: String(m.relation || '').trim() || (isNep ? 'परिवार सदस्य' : 'Family Member'),
      isMinor: Boolean(m.isMinor)
    });
  }
  return members;
}

function mergeClientMembersWithAi(aiMembers = [], extra = {}, isNep = false) {
  const result = [];
  const seen = new Set();
  const normKey = (name) => String(name || '').toLowerCase().replace(/^(mr\.?|mrs\.?|miss\.?|ms\.?|श्री|श्रीमती|सुश्री)\s+/i, '').replace(/\s+/g, ' ').trim();

  const pushUnique = (m) => {
    if (!m || !String(m.name || '').trim()) return;
    const key = normKey(m.name);
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push({
      name: String(m.name).trim(),
      docNo: String(m.docNo || '').trim() || '-',
      relation: String(m.relation || '').trim() || (isNep ? 'परिवार सदस्य' : 'Family Member'),
      isMinor: Boolean(m.isMinor)
    });
  };

  // Start with AI-extracted members (if applicantName was given manually and AI missed it, prepend applicant)
  const appName = String(extra.applicantName || '').trim();
  const appCtz = String(extra.applicantCitizenshipNo || '').trim();
  const aiHasApplicant = (aiMembers || []).some((m) => {
    const r = String(m?.relation || '').toLowerCase();
    return r === 'applicant' || r === 'आवेदक';
  });
  if (appName && !aiHasApplicant) {
    pushUnique({ name: appName, docNo: appCtz || '-', relation: isNep ? 'आवेदक' : 'Applicant' });
  }

  for (const m of aiMembers || []) {
    pushUnique(m);
  }

  // Always preserve complete manual cards & photo-less minor cards from client
  const structured = Array.isArray(extra.familyMembersStructured) ? extra.familyMembersStructured : [];
  for (const m of structured) {
    if (m && String(m.name || '').trim() && (!m.hasPhoto || isMemberEntryComplete(m))) {
      pushUnique(m);
    }
  }
  return result;
}

function buildEnglishRelationshipData(raw = {}, userHints = {}, settings = {}, demoMode = false, aiSkipped = false) {
  const extra = userHints.extraInputs || {};
  const membersArr = Array.isArray(raw.familyMembers) ? raw.familyMembers : [];
  const generatedLines = membersArr
    .filter((m) => m && m.name)
    .map((m) => `${String(m.name).trim()} | ${String(m.relation || 'Family Member').trim()} | ${String(m.docNo || '-').trim()}`)
    .join('\n');

  const derivedFather = deriveParentFromMembers(membersArr, ['father', 'बुवा']);
  const derivedMother = deriveParentFromMembers(membersArr, ['mother', 'आमा']);
  const derivedGrandfather = deriveParentFromMembers(membersArr, ['grandfather', 'हजुरबुवा']);

  const applicantName = raw.fullNameEn || extra.applicantName || (membersArr[0]?.name || '');
  const applicantCtz = raw.citizenshipNo || extra.applicantCitizenshipNo || (membersArr[0]?.docNo && membersArr[0].docNo !== '-' ? membersArr[0].docNo : '');

  return mergeOfficeAndHints({
    serviceType: 'english_relationship',
    applicantTitle: raw.applicantTitle || (raw.genderEn === 'Female' ? 'Mrs.' : 'Mr.'),
    fullNameNp: raw.fullNameNp || applicantName,
    fullNameEn: applicantName,
    genderEn: raw.genderEn || 'Male',
    genderNp: raw.genderEn === 'Female' ? 'महिला' : 'पुरुष',
    citizenshipNo: applicantCtz,
    nidNo: extra.nidNo || raw.nidNo || '',
    passportNo: extra.passportNo || raw.passportNo || '',
    grandfatherNameEn: extra.grandfatherNameEn || raw.grandfatherNameEn || derivedGrandfather || '',
    fatherNameEn: raw.fatherNameEn || derivedFather || '',
    motherNameEn: raw.motherNameEn || derivedMother || '',
    formerWardEn: extra.formerWardEn || raw.formerWardEn || '',
    permMunicipalityEn: raw.permMunicipalityEn || 'Inaruwa',
    permDistrictEn: raw.permDistrictEn || 'Sunsari',
    permWardEn: raw.permWardEn || settings.wardNoEn || '2',
    familyMembers: membersArr,
    familyMembersEn: extra.familyMembersEn || generatedLines,
    aiSkipped,
    confidenceNotes: raw.confidenceNotes || (aiSkipped
      ? '⚡ Direct Client Entry — AI call skipped (0 API cost). Review the 3 columns below and Print!'
      : (demoMode ? 'Demo English Relationship Verification — click "🖨️ Print Directly" or review the A4 Preview tab!' : '')),
    staffInsights: raw.staffInsights || {
      summaryNp: `${applicantName || 'Applicant'} — ${membersArr.length || 1} जनाको अंग्रेजी नाता प्रमाणित तयार छ${aiSkipped ? ' (AI नचलाई सिधै तयार)' : ''}`,
      criticalFlags: [],
      documentQuality: aiSkipped || demoMode ? 'good' : 'fair',
      recommendedAction: 'नाम, नागरिकता/जन्म दर्ता नं. र नाता जाँच गरी सिधै Print Directly थिच्नुहोस् ।'
    },
    demoMode
  }, userHints, settings);
}

function buildNepaliRelationshipData(raw = {}, userHints = {}, settings = {}, demoMode = false, aiSkipped = false) {
  const extra = userHints.extraInputs || {};
  const membersArr = Array.isArray(raw.familyMembers) ? raw.familyMembers : [];
  const generatedLines = membersArr
    .filter((m) => m && m.name)
    .map((m) => `${String(m.name).trim()} | ${String(m.relation || 'परिवार सदस्य').trim()} | ${String(m.docNo || '-').trim()}`)
    .join('\n');

  const derivedFather = deriveParentFromMembers(membersArr, ['बुवा', 'बाबु', 'father']);
  const derivedMother = deriveParentFromMembers(membersArr, ['आमा', 'mother']);
  const derivedGrandfather = deriveParentFromMembers(membersArr, ['हजुरबुवा', 'बाजे', 'grandfather']);

  const applicantName = raw.fullNameNp || extra.applicantName || (membersArr[0]?.name || '');
  const applicantCtz = raw.citizenshipNo || extra.applicantCitizenshipNo || (membersArr[0]?.docNo && membersArr[0].docNo !== '-' ? membersArr[0].docNo : '');

  return mergeOfficeAndHints({
    serviceType: 'nepali_relationship',
    fullNameNp: applicantName,
    fullNameEn: raw.fullNameEn || '',
    genderNp: raw.genderNp || 'पुरुष',
    genderEn: raw.genderNp === 'महिला' ? 'Female' : 'Male',
    citizenshipNo: applicantCtz,
    grandfatherNameNp: extra.grandfatherNameNp || raw.grandfatherNameNp || derivedGrandfather || '',
    fatherNameNp: raw.fatherNameNp || derivedFather || '',
    motherNameNp: raw.motherNameNp || derivedMother || '',
    formerWardNp: extra.formerWardNp || raw.formerWardNp || '',
    permMunicipalityNp: raw.permMunicipalityNp || settings.municipalityNameNp || 'इनरुवा नगरपालिका',
    permDistrictNp: raw.permDistrictNp || settings.officeDistrictNp || 'सुनसरी',
    permWardNp: raw.permWardNp || settings.wardNoNp || '२',
    familyMembers: membersArr,
    familyMembersNp: extra.familyMembersNp || generatedLines,
    aiSkipped,
    confidenceNotes: raw.confidenceNotes || (aiSkipped
      ? '⚡ Direct Client Entry — AI call skipped (0 API cost). Review the 3 columns below and Print!'
      : (demoMode ? 'Demo Nepali Relationship Verification — click "🖨️ Print Directly" or review the A4 Preview tab!' : '')),
    staffInsights: raw.staffInsights || {
      summaryNp: `${applicantName || 'आवेदक'} — ${membersArr.length || 1} जनाको नेपाली नाता प्रमाणित तयार छ${aiSkipped ? ' (AI नचलाई सिधै तयार)' : ''}`,
      criticalFlags: [],
      documentQuality: aiSkipped || demoMode ? 'good' : 'fair',
      recommendedAction: 'नाम, नागरिकता/जन्म दर्ता नं. र नाता जाँच गरी सिधै Print Directly थिच्नुहोस् ।'
    },
    demoMode
  }, userHints, settings);
}

function getDemoEnglishRelationship(userHints = {}, settings = {}) {
  return buildEnglishRelationshipData({
    applicantTitle: 'Mr.',
    fullNameNp: 'सञ्जय यादव',
    fullNameEn: 'Sanjay Yadav',
    genderEn: 'Male',
    citizenshipNo: '061037/157672',
    nidNo: '618-373-844-9',
    passportNo: 'PA4300440',
    grandfatherNameEn: 'Ram Prasad Yadav',
    fatherNameEn: 'Surendra Prasad Yadav',
    motherNameEn: 'Bina Devi Yadav',
    formerWardEn: '7',
    familyMembers: [
      { name: 'Mr. Sanjay Yadav', docNo: '061037/157672', relation: 'Applicant' },
      { name: 'Mrs. Sabhyata Niraula', docNo: '061037/166546', relation: "Applicant's Wife" },
      { name: 'Miss. Aaradhya Yadav', docNo: '2072042704293', relation: "Applicant's Daughter", isMinor: true },
      { name: 'Mr. Aayansh Yadav', docNo: '-', relation: "Applicant's Son", isMinor: true },
      { name: 'Mr. Surendra Prasad Yadav', docNo: '8268/640', relation: "Applicant's Father" },
      { name: 'Mrs. Bina Devi Yadav', docNo: '12436/14436', relation: "Applicant's Mother" }
    ]
  }, userHints, settings, true, false);
}

function getDemoNepaliRelationship(userHints = {}, settings = {}) {
  return buildNepaliRelationshipData({
    fullNameNp: 'सञ्जय यादव',
    fullNameEn: 'Sanjay Yadav',
    genderNp: 'पुरुष',
    citizenshipNo: '०६१०३७/१५७६७२',
    grandfatherNameNp: 'राम प्रसाद यादव',
    fatherNameNp: 'सुरेन्द्र प्रसाद यादव',
    motherNameNp: 'बिना देवी यादव',
    formerWardNp: '७',
    familyMembers: [
      { name: 'सञ्जय यादव', docNo: '०६१०३७/१५७६७२', relation: 'आवेदक' },
      { name: 'सभ्यता निरौला', docNo: '०६१०३७/१६६५४६', relation: 'श्रीमती' },
      { name: 'आराध्या यादव', docNo: '२०७२०४२७०४२९३', relation: 'छोरी', isMinor: true },
      { name: 'आयांश यादव', docNo: '-', relation: 'छोरा', isMinor: true },
      { name: 'सुरेन्द्र प्रसाद यादव', docNo: '८२६८/६४०', relation: 'बुवा' },
      { name: 'बिना देवी यादव', docNo: '१२४३६/१४४३६', relation: 'आमा' }
    ]
  }, userHints, settings, true, false);
}

async function extractCitizenshipData({ frontImagePath, backImagePath, supportingImagePath, parentsImagePath, familyDocPaths = [], userHints, settings, forceAi = false }) {
  const existingFamilyPaths = (Array.isArray(familyDocPaths) ? familyDocPaths : []).filter((p) => p && fs.existsSync(p));
  const imagePaths = [
    frontImagePath,
    backImagePath,
    supportingImagePath,
    parentsImagePath,
    ...existingFamilyPaths
  ].filter((p) => p && fs.existsSync(p));
  const isBirthReg = userHints?.serviceType === 'birth_registration';
  const isBirthCopy = userHints?.serviceType === 'birth_copy';
  const isMarriageReg = userHints?.serviceType === 'marriage_registration';
  const isMigrationReg = userHints?.serviceType === 'migration_registration';
  const isEngRel = userHints?.serviceType === 'english_relationship';
  const isNepRel = userHints?.serviceType === 'nepali_relationship';
  const isPhotocopy = userHints?.serviceType === 'photocopy';
  const isRel = isEngRel || isNepRel;

  // Direct Photocopy: 0 AI calls, print uploaded photo(s) straight to A4!
  if (isPhotocopy) {
    const extraPhoto = userHints?.extraInputs || {};
    const copies = Math.min(3, Math.max(1, parseInt(extraPhoto.copies || '1', 10) || 1));
    const layoutMode = extraPhoto.layoutMode || 'Auto (Fit A4)';
    const validFront = frontImagePath && fs.existsSync(frontImagePath) ? frontImagePath : null;
    const validBack = backImagePath && fs.existsSync(backImagePath) ? backImagePath : null;
    return {
      serviceType: 'photocopy',
      isPhotocopy: true,
      aiSkipped: true,
      fullNameNp: 'फोटोकपी (Photocopy)',
      fullNameEn: 'Direct Photocopy',
      citizenshipNo: `${copies} ${copies === 1 ? 'copy' : 'copies'} · ${layoutMode}`,
      phone: userHints?.phone || '',
      frontImagePath: validFront,
      backImagePath: validBack,
      copies,
      layoutMode,
      confidenceNotes: `🖨️ Direct Photocopy (${copies} ${copies === 1 ? 'copy' : 'copies'}) — 0 AI Calls, sent straight to printer!`,
      staffInsights: {
        summaryNp: `फोटोकपी — ${validBack ? 'अगाडि र पछाडि (२ फोटो)' : '१ फोटो'} · ${copies} प्रति`,
        criticalFlags: [],
        documentQuality: 'good',
        recommendedAction: 'सिधै प्रिन्ट हुँदैछ (चाहिएमा पुन: Print Directly थिच्न मिल्छ) ।'
      },
      demoMode: false
    };
  }

  // Smart Skip-AI for Nabalak Parichayapatra (Minor ID Card): only Birth Registration No. needed (0 AI calls!)
  if (userHints?.serviceType === 'nabalak_id') {
    const extraN = userHints?.extraInputs || {};
    const bReg = String(extraN.birthRegNo || '').trim();
    const appRole = extraN.applicantRole === 'आमा' ? 'आमा' : 'बाबु';
    return {
      serviceType: 'nabalak_id',
      aiSkipped: true,
      fullNameNp: bReg ? `नाबालक परिचयपत्र (${bReg})` : 'नाबालक परिचयपत्र',
      fullNameEn: bReg ? `Minor ID (${bReg})` : 'Minor ID Card',
      birthRegNo: bReg,
      applicantRole: appRole,
      phone: String(userHints?.phone || '').trim(),
      confidenceNotes: `⚡ Direct Entry (0 AI Calls) — Click "👧 Open & Auto-Fill in Sifaris (अनुसूची-१३)" to populate from DONIDCR Birth Reg #${bReg}.`,
      recommendedAction: 'माथिको "👧 Open & Auto-Fill in Sifaris (अनुसूची-१३)" थिचेर DONIDCR बाट स्वतः भर्नुहोस् ।',
      demoMode: false
    };
  }

  // Smart Skip-AI for Birth Registration when citizen typed Baby + Marriage Reg No. or Parent Ctz details with NO photos (0 AI cost!)
  const extra = userHints?.extraInputs || {};
  if (isBirthReg && imagePaths.length === 0 && !forceAi) {
    const hasTypedBirth = Boolean(
      extra.childFullNameNp || extra.childFullNameEn || extra.marriageRegNo || extra.fatherCtzNo || extra.motherCtzNo
    );
    if (hasTypedBirth) {
      const built = buildBirthRegistrationData({}, userHints, settings, false, false);
      built.aiSkipped = true;
      built.confidenceNotes = extra.marriageRegNo
        ? `⚡ Direct Entry (0 AI Calls) — Online Marriage Reg No. ${extra.marriageRegNo} provided.`
        : '⚡ Direct Entry (0 AI Calls) — Click "🔍 Verify CIMS" (or auto-CIMS) to populate Father/Mother names & DOBs.';
      return built;
    }
  }

  // Smart Skip-AI & Selective-AI for Relationship Verification (English & Nepali)
  const structuredMembers = Array.isArray(extra.familyMembersStructured) ? extra.familyMembersStructured : [];
  if (isRel && !forceAi) {
    const hasApplicantPhoto = Boolean((frontImagePath && fs.existsSync(frontImagePath)) || (backImagePath && fs.existsSync(backImagePath)));
    const appName = String(extra.applicantName || '').trim();
    const appCtz = String(extra.applicantCitizenshipNo || '').trim();
    const applicantComplete = Boolean(appName && (appCtz || !hasApplicantPhoto));

    const photoMembers = structuredMembers.filter((m) => m && m.hasPhoto);
    const hasUntrackedFamilyPhotos = existingFamilyPaths.length > photoMembers.length;
    const allFamilyComplete = !hasUntrackedFamilyPhotos && structuredMembers.every(isMemberEntryComplete);
    const hasAnyManualData = Boolean(appName || structuredMembers.some((m) => m && String(m.name || '').trim()));

    // If client entered all details (including minors without photo), SKIP AI completely! (0 API calls)
    if (hasAnyManualData && applicantComplete && allFamilyComplete) {
      const directMembers = buildDirectRelationshipMembers(extra, isNepRel);
      const directRaw = {
        fullNameEn: isEngRel ? appName : '',
        fullNameNp: isNepRel ? appName : appName,
        citizenshipNo: appCtz,
        familyMembers: directMembers
      };
      return isNepRel
        ? buildNepaliRelationshipData(directRaw, userHints, settings, false, true)
        : buildEnglishRelationshipData(directRaw, userHints, settings, false, true);
    }
  }

  const provider = settings.aiProvider || 'gemini';
  const hasGeminiKey = Boolean(settings.geminiApiKey && settings.geminiApiKey.trim());
  const hasOpenaiKey = Boolean(settings.openaiApiKey && settings.openaiApiKey.trim());

  if (provider === 'demo' || (provider === 'gemini' && !hasGeminiKey) || (provider === 'openai' && !hasOpenaiKey) || imagePaths.length === 0) {
    // If relationship verification has manual entries even with no API key / no photos, use them instead of demo dummy data!
    if (isRel && (extra.applicantName || structuredMembers.some((m) => m && String(m.name || '').trim()))) {
      const directMembers = buildDirectRelationshipMembers(extra, isNepRel);
      const directRaw = {
        fullNameEn: isEngRel ? String(extra.applicantName || '').trim() : '',
        fullNameNp: String(extra.applicantName || '').trim(),
        citizenshipNo: String(extra.applicantCitizenshipNo || '').trim(),
        familyMembers: directMembers
      };
      return isNepRel
        ? buildNepaliRelationshipData(directRaw, userHints, settings, false, true)
        : buildEnglishRelationshipData(directRaw, userHints, settings, false, true);
    }
    // If birth registration has manual client details with no photos (no parent citizenships available), use them directly (0 AI calls)!
    if (isBirthReg && (extra.childFullNameNp || extra.childFullNameEn || extra.fatherFullNameNp || extra.motherFullNameNp)) {
      const directBirth = buildBirthRegistrationData({}, userHints, settings, false, false);
      directBirth.aiSkipped = true;
      directBirth.confidenceNotes = '⚡ Direct Client Entry (No parent citizenship photos uploaded) — AI skipped (0 API calls). Review & Auto-Fill!';
      return directBirth;
    }
    // NEVER fill fake demo person names when REAL photos were uploaded and API key is simply missing on this PC!
    if (imagePaths.length > 0 && provider !== 'demo') {
      const missingKeyMsg = '⚠️ AI API Key is not configured on this PC! Open ⚙️ Settings, paste your Gemini/OpenAI API Key, click Save, then click 🔄 Re-Analyze AI.';
      const blankRaw = {
        confidenceNotes: missingKeyMsg,
        missingFields: ['API Key not set in Settings on this PC'],
        documentQuality: 'fair',
        recommendedAction: 'यो कम्प्युटरको ⚙️ Settings मा Gemini API Key राखी Save गर्नुहोस् र 🔄 Re-Analyze AI थिच्नुहोस् ।'
      };
      if (isBirthReg) return buildBirthRegistrationData(blankRaw, userHints, settings, false, false);
      if (isBirthCopy) return buildBirthRegistrationData(blankRaw, userHints, settings, false, true);
      if (isMarriageReg) return buildMarriageRegistrationData(blankRaw, userHints, settings, false);
      if (isMigrationReg) return buildMigrationRegistrationData(blankRaw, userHints, settings, false);
      if (isEngRel) return buildEnglishRelationshipData(blankRaw, userHints, settings, false, false);
      if (isNepRel) return buildNepaliRelationshipData(blankRaw, userHints, settings, false, false);
      return buildNormalizedData(blankRaw, userHints, settings, false);
    }

    if (isBirthReg) return getDemoBirthRegistration(userHints, settings);
    if (isBirthCopy) return getDemoBirthCopy(userHints, settings);
    if (isMarriageReg) return getDemoMarriageRegistration(userHints, settings);
    if (isMigrationReg) return getDemoMigrationRegistration(userHints, settings);
    if (isEngRel) return getDemoEnglishRelationship(userHints, settings);
    if (isNepRel) return getDemoNepaliRelationship(userHints, settings);
    return getDemoExtraction(userHints, settings);
  }

  // For Relationship Verification with partial manual details, send ONLY the photos that still need AI + pass client hints!
  let targetImagePaths = imagePaths;
  let relHintSuffix = '';
  if (isRel && !forceAi && (extra.applicantName || structuredMembers.length > 0)) {
    const neededPaths = [];
    const appName = String(extra.applicantName || '').trim();
    const appCtz = String(extra.applicantCitizenshipNo || '').trim();
    if (!appName || !appCtz) {
      for (const p of [frontImagePath, backImagePath, supportingImagePath, parentsImagePath]) {
        if (p && fs.existsSync(p)) neededPaths.push(p);
      }
    }
    const hintLines = [];
    if (appName || appCtz) {
      hintLines.push(`- Applicant hint from client: Name="${appName}", CitizenshipNo="${appCtz}"`);
    }
    const incompletePhotoIndices = new Set();
    for (const m of structuredMembers) {
      if (m && m.hasPhoto && !isMemberEntryComplete(m) && typeof m.fileIndex === 'number') {
        incompletePhotoIndices.add(m.fileIndex);
        if (m.name || m.relation || m.docNo) {
          hintLines.push(`- Family Doc #${m.fileIndex + 1} hint: Name="${m.name || ''}", Relation="${m.relation || ''}", DocNo="${m.docNo || ''}", Minor=${Boolean(m.isMinor)}`);
        }
      }
    }
    if (structuredMembers.length > 0) {
      existingFamilyPaths.forEach((p, idx) => {
        if (incompletePhotoIndices.has(idx)) neededPaths.push(p);
      });
    } else {
      neededPaths.push(...existingFamilyPaths);
    }
    if (neededPaths.length > 0) {
      targetImagePaths = neededPaths;
    }
    if (hintLines.length > 0) {
      relHintSuffix = `\n\nClient-provided optional hints (respect these relationships/names when matching documents):\n${hintLines.join('\n')}`;
    }
  }

  const promptText = (isBirthCopy
    ? BIRTH_COPY_PROMPT
    : isBirthReg
      ? BIRTH_REGISTRATION_PROMPT
      : isMarriageReg
        ? MARRIAGE_REGISTRATION_PROMPT
        : isMigrationReg
          ? MIGRATION_REGISTRATION_PROMPT
          : isEngRel
            ? ENGLISH_RELATIONSHIP_PROMPT
            : isNepRel
              ? NEPALI_RELATIONSHIP_PROMPT
              : EXTRACTION_PROMPT) + relHintSuffix;
  let raw;
  if (provider === 'openai') {
    raw = await analyzeWithOpenAI(targetImagePaths, settings, promptText);
  } else {
    raw = await analyzeWithGemini(targetImagePaths, settings, promptText);
  }

  if (isBirthCopy) return buildBirthRegistrationData(raw, userHints, settings, false, true);
  if (isBirthReg) return buildBirthRegistrationData(raw, userHints, settings, false, false);
  if (isMarriageReg) return buildMarriageRegistrationData(raw, userHints, settings, false);
  if (isMigrationReg) return buildMigrationRegistrationData(raw, userHints, settings, false);
  if (isEngRel) {
    raw.familyMembers = mergeClientMembersWithAi(raw.familyMembers, extra, false);
    return buildEnglishRelationshipData(raw, userHints, settings, false, false);
  }
  if (isNepRel) {
    raw.familyMembers = mergeClientMembersWithAi(raw.familyMembers, extra, true);
    return buildNepaliRelationshipData(raw, userHints, settings, false, false);
  }
  return normalizeExtracted(raw, userHints, settings);
}

module.exports = {
  extractCitizenshipData,
  getDemoExtraction
};
