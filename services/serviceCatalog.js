const SERVICES = [
  {
    id: 'photocopy',
    icon: '🖨️',
    titleNp: 'फोटोकपी (Photocopy)',
    titleEn: 'Direct Photocopy Print',
    descNp: 'एक वा धेरै कागजातको फोटो छान्नुहोस् — सिधै प्रिन्ट हुन्छ (AI बिना)',
    showOnQr: true,
    isPhotocopy: true,
    uploadGuideNp: [
      'एकैपटक १ देखि १५ वटासम्म कागजातको फोटो खिच्नुहोस् वा ग्यालरीबाट छान्नुहोस्',
      'प्रति (Copies) र लेआउट छानी सिधै प्रिन्ट पठाउनुहोस् — AI खर्च लाग्दैन'
    ],
    supportingDoc: null,
    extraFields: []
  },
  {
    id: 'birth_registration',
    icon: '👶',
    titleNp: 'बच्चाको जन्म दर्ता',
    titleEn: 'Child Birth Registration',
    descNp: 'बच्चाको नाम लेखेर बाबुआमाको कागजात अपलोड गर्नुहोस्',
    showOnQr: true,
    isDonidcr: true,
    uploadSlots: {
      frontTitleNp: '१. बाबुको नागरिकताको फोटो (Father Citizenship)',
      frontHintNp: 'बाबुको नागरिकताको स्पष्ट फोटो खिच्नुहोस्',
      backTitleNp: '२. आमाको नागरिकताको फोटो (Mother Citizenship)',
      backHintNp: 'आमाको नागरिकताको स्पष्ट फोटो खिच्नुहोस्',
      supportingTitleNp: '३. अस्पतालको जन्म कार्ड / खोप कार्ड',
      supportingHintNp: 'जन्म मिति र अस्पताल AI ले आफै पढ्छ'
    },
    uploadGuideNp: [
      'बाबु र/वा आमाको नागरिकताको फोटो',
      'अस्पतालको जन्म कार्ड / खोप कार्ड',
      'बाबु-आमाको विवाह दर्ता प्रमाण-पत्र'
    ],
    supportingDoc: {
      titleNp: 'अस्पतालको जन्म कार्ड / खोप कार्ड',
      titleEn: 'Hospital Birth Card',
      hintNp: 'बच्चाको जन्म मिति र अस्पतालको नाम AI ले आफै पढ्नेछ'
    },
    optionalParentsDoc: {
      titleNp: 'बाबु-आमाको विवाह दर्ता प्रमाण-पत्र',
      titleEn: "Parents' Marriage Certificate",
      hintNp: 'विवाह दर्ता नं. र मिति AI ले आफै पढ्नेछ'
    },
    extraFields: [
      { name: 'childFullNameNp', labelNp: 'बच्चाको पूरा नाम (नेपालीमा)', labelEn: "Child's Full Name (Nepali)", type: 'text', placeholder: 'उदा: आरव मेहता' },
      { name: 'childFullNameEn', labelNp: 'बच्चाको पूरा नाम (English मा)', labelEn: "Child's Full Name (English)", type: 'text', placeholder: 'e.g. Aarav Mehta' },
      { name: 'childDobBs', labelNp: 'बच्चाको जन्म मिति (वि.सं. YYYY-MM-DD)', labelEn: "Child's DOB (BS)", type: 'text', placeholder: 'उदा: 2083-05-12' },
      { name: 'fatherFullNameNp', labelNp: 'बाबुको पूरा नाम (नेपालीमा)', labelEn: "Father's Full Name (Nepali)", type: 'text', placeholder: 'उदा: राम कुमार मेहता' },
      { name: 'fatherFullNameEn', labelNp: 'बाबुको पूरा नाम (English मा)', labelEn: "Father's Full Name (English)", type: 'text', placeholder: 'e.g. Ram Kumar Mehta' },
      { name: 'motherFullNameNp', labelNp: 'आमाको पूरा नाम (नेपालीमा)', labelEn: "Mother's Full Name (Nepali)", type: 'text', placeholder: 'उदा: सीता देवी मेहता' },
      { name: 'motherFullNameEn', labelNp: 'आमाको पूरा नाम (English मा)', labelEn: "Mother's Full Name (English)", type: 'text', placeholder: 'e.g. Sita Devi Mehta' },
      { name: 'grandfatherNameNp', labelNp: 'हजुरबुवाको नाम (नेपालीमा)', labelEn: "Grandfather's Name (Nepali)", type: 'text', placeholder: 'उदा: राम प्रसाद मेहता' },
      { name: 'marriageRegNo', labelNp: 'बाबु-आमाको विवाह दर्ता नं.', labelEn: "Parents' Marriage Reg No.", type: 'text', placeholder: 'उदा: 2081021500123' },
      { name: 'marriageDateBs', labelNp: 'बाबु-आमाको विवाह मिति (वि.सं.)', labelEn: "Parents' Marriage Date (BS)", type: 'text', placeholder: 'उदा: 2080-11-15' },
      {
        name: 'childGender',
        labelNp: 'बच्चाको लिङ्ग',
        labelEn: 'Gender',
        type: 'select',
        options: ['पुरूष', 'महिला', 'अन्य'],
        defaultValue: 'पुरूष'
      },
      {
        name: 'informantRole',
        labelNp: 'सूचक को हुनुहुन्छ?',
        labelEn: 'Informant (Applicant)',
        type: 'select',
        options: ['बाबु', 'आमा', 'बाजे'],
        defaultValue: 'बाबु'
      }
    ]
  },
  {
    id: 'birth_copy',
    icon: '📜',
    titleNp: 'जन्म दर्ता प्रतिलिपी',
    titleEn: 'Birth Cert Copy (Old/Backlog)',
    descNp: 'पुरानो हातले लेखेको जन्म दर्ता अनलाइन/प्रतिलिपी बनाउन',
    showOnQr: true,
    isDonidcr: true,
    uploadSlots: {
      frontTitleNp: '१. पुरानो जन्म दर्ताको प्रमाण-पत्रको फोटो *',
      frontHintNp: 'पुरानो जन्म दर्ता (नेपाली र अंग्रेजी दुवै देखिने गरी) फोटो खिच्नुहोस्',
      backTitleNp: '२. बाबुको नागरिकताको फोटो *',
      backHintNp: 'बाबुको नागरिकताको फोटो खिच्नुहोस्',
      supportingTitleNp: '३. आमाको नागरिकताको फोटो',
      supportingHintNp: 'आमाको नागरिकताको फोटो खिच्नुहोस्'
    },
    uploadGuideNp: [
      'पुरानो जन्म दर्ता प्रमाण-पत्रको स्पष्ट फोटो (दर्ता नं., दर्ता मिति र पञ्जिकाधिकारीको नाम देखिने)',
      'बाबुको नागरिकताको फोटो',
      'आमाको नागरिकताको फोटो'
    ],
    supportingDoc: {
      titleNp: 'आमाको नागरिकताको फोटो',
      titleEn: "Mother's Citizenship Photo",
      hintNp: 'आमाको नागरिकताको फोटो राख्नुहोस्'
    },
    extraFields: [
      { name: 'oldRegFormNo', labelNp: 'पुरानो दर्ता नं. (ऐच्छिक — AI ले आफै पढ्छ)', labelEn: 'Old Reg No. (optional)', type: 'text', placeholder: 'उदा: 200' },
      { name: 'oldRegDateBs', labelNp: 'पुरानो दर्ता मिति वि.सं. (ऐच्छिक)', labelEn: 'Old Reg Date BS (optional)', type: 'text', placeholder: 'उदा: 2074-10-17' },
      {
        name: 'informantRole',
        labelNp: 'सूचक को हुनुहुन्छ?',
        labelEn: 'Informant (Applicant)',
        type: 'select',
        options: ['बाबु', 'आमा'],
        defaultValue: 'आमा'
      }
    ]
  },
  {
    id: 'nabalak_id',
    icon: '👧',
    titleNp: 'नाबालक परिचयपत्र',
    titleEn: 'Minor ID Card (अनुसूची-१३)',
    descNp: 'बच्चाको अनलाइन जन्मदर्ता नं. मात्र राख्नुहोस् — सम्पूर्ण विवरण स्वतः भरिन्छ',
    showOnQr: true,
    isDonidcr: false,
    uploadGuideNp: [
      'बच्चाको अनलाइन जन्मदर्ता प्रमाण पत्र नं. (Online Birth Reg No.) मात्र भए पुग्छ — फोटो आवश्यक पर्दैन!'
    ],
    supportingDoc: null,
    extraFields: [
      { name: 'birthRegNo', labelNp: 'बच्चाको अनलाइन जन्मदर्ता प्रमाण पत्र नं. *', labelEn: 'Online Birth Registration No. *', type: 'text', placeholder: 'उदा: 2072111209745' },
      { name: 'applicantRole', labelNp: 'निवेदक को हुनुहुन्छ? (Applicant)', labelEn: 'Applicant (Father / Mother)', type: 'select', options: ['बाबु', 'आमा'], defaultValue: 'बाबु' }
    ]
  },
  {
    id: 'marriage_registration',
    icon: '💍',
    titleNp: 'विवाह दर्ता',
    titleEn: 'Marriage Registration',
    descNp: 'पति-पत्नीको नागरिकता अपलोड गरी विवाह दर्ता गर्नुहोस्',
    showOnQr: true,
    isDonidcr: true,
    uploadSlots: {
      frontTitleNp: '१. दुलाहा (पति) को नागरिकताको फोटो *',
      frontHintNp: 'पतिको नागरिकताको फोटो खिच्नुहोस्',
      backTitleNp: '२. दुलही (पत्नी) को नागरिकताको फोटो *',
      backHintNp: 'पत्नीको नागरिकताको फोटो खिच्नुहोस्',
      supportingTitleNp: '३. बाबु-आमाको नागरिकता / जन्म दर्ता (ऐच्छिक)',
      supportingHintNp: 'बाबु-आमाको नागरिकता वा जन्म दर्ता भएमा फोटो राख्नुहोस्'
    },
    uploadGuideNp: [
      'दुलाहा (पति) को नागरिकताको स्पष्ट फोटो',
      'दुलही (पत्नी) को नागरिकताको स्पष्ट फोटो',
      'ऐच्छिक: बाबु-आमाको नागरिकता वा जन्म दर्ताको फोटो (भएमा राख्नुहोस्)'
    ],
    supportingDoc: {
      titleNp: 'बाबु-आमाको नागरिकता / जन्म दर्ता (ऐच्छिक)',
      titleEn: "Parents' Citizenship / Birth Cert (Optional)",
      hintNp: 'बाबु-आमाको नागरिकता वा जन्म दर्ता भएमा राख्नुहोस् (अनिवार्य होइन)'
    },
    optionalParentsDoc: {
      titleNp: 'अर्को अभिभावकको नागरिकता / विवाह कार्ड (ऐच्छिक)',
      titleEn: "Other Parent's Citizenship / Marriage Card (Optional)",
      hintNp: 'अर्को अभिभावकको नागरिकता वा विवाह कार्ड भएमा राख्नुहोस्'
    },
    extraFields: [
      { name: 'marriageDateBs', labelNp: 'विवाह भएको मिति (वि.सं. YYYY-MM-DD)', labelEn: 'Marriage Date (BS)', type: 'text', placeholder: 'उदा: 2082-11-15' },
      { name: 'marriageVillageLoc', labelNp: 'विवाह भएको स्थान (सामान्यतया दुलहीको ठेगाना)', labelEn: "Marriage Place (Bride's Address)", type: 'text', placeholder: 'दुलहीको ठेगाना (AI ले आफै भर्छ)' },
      { name: 'husbandBirthId', labelNp: 'दुलाहाको जन्म दर्ता नं. (भएमा)', labelEn: 'Husband Birth ID (optional)', type: 'text', placeholder: 'खाली छोडेमा आफै बन्छ' },
      { name: 'wifeBirthId', labelNp: 'दुलहीको जन्म दर्ता नं. (भएमा)', labelEn: 'Wife Birth ID (optional)', type: 'text', placeholder: 'खाली छोडेमा आफै बन्छ' },
      {
        name: 'applicantWho',
        labelNp: 'सूचक को हुनुहुन्छ?',
        labelEn: 'Applicant',
        type: 'select',
        options: ['husband', 'wife'],
        defaultValue: 'husband'
      }
    ]
  },
  {
    id: 'migration_registration',
    icon: '🚚',
    titleNp: 'बसाइँ सराइ दर्ता',
    titleEn: 'Migration Registration',
    descNp: 'परिवार मूलीको नागरिकता अपलोड गरी बसाइँ सराइ (सरी जाने / सरी आएको) दर्ता गर्नुहोस्',
    showOnQr: true,
    isDonidcr: true,
    uploadSlots: {
      frontTitleNp: '१. परिवार मूलीको नागरिकताको अगाडिको फोटो *',
      frontHintNp: 'बसाइँ सर्ने मुख्य व्यक्तिको नागरिकताको अगाडिको भाग',
      backTitleNp: '२. नागरिकताको पछाडिको फोटो / अन्य सदस्यको नागरिकता (ऐच्छिक)',
      backHintNp: 'अंग्रेजी नाम र जारी मितिको लागि पछाडिको भाग खिच्नुहोस्',
      supportingTitleNp: '३. लालपुर्जा / पुरानो बसाइँ सराइ वा अन्य प्रमाण (ऐच्छिक)',
      supportingHintNp: 'भएमा राख्नुहोस् — नयाँ ठेगाना र विवरण AI ले पढ्छ'
    },
    uploadGuideNp: [
      'परिवार मूली (आवेदक) को नागरिकताको अगाडि र पछाडिको फोटो',
      'ऐच्छिक: लालपुर्जा वा पुरानो बसाइँ सराइ प्रमाण-पत्र (भएमा)'
    ],
    supportingDoc: {
      titleNp: 'लालपुर्जा / पुरानो बसाइँ सराइ प्रमाण (ऐच्छिक)',
      titleEn: 'Lalpurja / Migration Proof (Optional)',
      hintNp: 'भएमा फोटो राख्नुहोस् (अनिवार्य होइन)'
    },
    extraFields: [
      {
        name: 'migrateFrom',
        labelNp: 'बसाइँ सराइको किसिम',
        labelEn: 'Migration Direction (T=Out / F=In)',
        type: 'select',
        options: ['T', 'F'],
        defaultValue: 'T'
      },
      { name: 'otherDistrictNp', labelNp: 'सरी जाने/आउने जिल्ला (नेपालीमा)', labelEn: 'Destination/Origin District', type: 'text', placeholder: 'उदा: सुनसरी / मोरङ / झापा' },
      { name: 'otherWardNo', labelNp: 'सरी जाने/आउने वडा नं.', labelEn: 'Destination/Origin Ward No.', type: 'text', placeholder: 'उदा: 5' },
      { name: 'otherVillageLoc', labelNp: 'सरी जाने/आउने गाउँ/टोल', labelEn: 'Destination/Origin Tole/Village', type: 'text', placeholder: 'उदा: इटहरी-५' },
      { name: 'headBirthId', labelNp: 'परिवार मूलीको जन्म दर्ता नं. (भएमा)', labelEn: 'Head Birth ID (optional)', type: 'text', placeholder: 'खाली छोडेमा आफै बन्छ' }
    ]
  },
  {
    id: 'citizenship_copy',
    icon: '🪪',
    titleNp: 'नागरिकता प्रतिलिपी',
    titleEn: 'Citizenship Copy',
    descNp: 'हराएको / झुत्रो भएको / नयाँ ढाँचाको प्रतिलिपी',
    showOnQr: true,
    uploadGuideNp: [
      'पुरानो नागरिकताको अगाडि र पछाडिको फोटो (वा फोटोकपीको फोटो)',
      'नागरिकता नं. र जन्म मिति स्पष्ट देखिने गरी खिच्नुहोस्'
    ],
    supportingDoc: null,
    extraFields: [
      {
        name: 'reason',
        labelNp: 'प्रतिलिपी लिनुको कारण',
        labelEn: 'Reason',
        type: 'select',
        options: ['हराएको', 'झुत्रो भएको', 'नयाँ ढाँचाको'],
        defaultValue: 'हराएको'
      },
      { name: 'fullNameNp', labelNp: 'आवेदकको नाम, थर नेपालीमा (ऐच्छिक)', labelEn: 'Full Name Nepali (optional)', type: 'text', placeholder: 'उदा: राम सेवक मेहता' },
      { name: 'fullNameEn', labelNp: 'Full Name in English (ऐच्छिक)', labelEn: 'Full Name English (optional)', type: 'text', placeholder: 'e.g. RAM SEBAK MEHTA' },
      { name: 'citizenshipNo', labelNp: 'नागरिकता नं. (ऐच्छिक)', labelEn: 'Citizenship No. (optional)', type: 'text', placeholder: 'उदा: 75729/76729' },
      { name: 'dobBs', labelNp: 'जन्म मिति वि.सं. YYYY/MM/DD (ऐच्छिक)', labelEn: 'DOB BS (optional)', type: 'text', placeholder: 'उदा: 2040/01/05' }
    ]
  },
  {
    id: 'unmarried',
    icon: '📄',
    titleNp: 'अविवाहित प्रमाणित सिफारिस',
    titleEn: 'Unmarried Certificate',
    descNp: 'हालसम्म अविवाहित रहेको प्रमाणित सिफारिस',
    uploadGuideNp: [
      'नागरिकताको अगाडि र पछाडिको फोटो',
      'ऐच्छिक: जन्म दर्ता वा शैक्षिक प्रमाणपत्रको फोटो'
    ],
    supportingDoc: {
      titleNp: 'अन्य कागजात (जन्म दर्ता / प्रमाणपत्र - ऐच्छिक)',
      titleEn: 'Birth / Academic Cert (Optional)',
      hintNp: 'भएमा फोटो राख्नुहोस् (अनिवार्य होइन)'
    },
    extraFields: [
      { name: 'grandfatherNameNp', labelNp: 'हजुरबुवाको नाम, थर', labelEn: "Grandfather's Name (Nepali)", type: 'text', placeholder: 'उदा: श्री ...' },
      { name: 'formerWardNp', labelNp: 'साविक वडा नं. (भएमा)', labelEn: 'Former Ward No. (optional)', type: 'text', placeholder: 'उदा: ७' }
    ]
  },
  {
    id: 'permanent_residence',
    icon: '🏠',
    titleNp: 'स्थायी बसोबास सिफारिस',
    titleEn: 'Permanent Residence',
    descNp: 'वडामा स्थायी रुपमा बसोबास गर्दै आएको सिफारिस',
    uploadGuideNp: [
      'नागरिकताको अगाडि र पछाडिको फोटो',
      'ऐच्छिक: लालपुर्जा वा मालपोत/घरजग्गा कर रसिदको फोटो'
    ],
    supportingDoc: {
      titleNp: 'लालपुर्जा वा कर रसिद (ऐच्छिक)',
      titleEn: 'Lalpurja / Tax Receipt (Optional)',
      hintNp: 'स्थायी बसोबास प्रमाणको लागि भएमा राख्नुहोस्'
    },
    extraFields: [
      { name: 'livingSinceBs', labelNp: 'कहिलेदेखि बसोबास (मिति/साल)', labelEn: 'Residing Since (BS Date/Year)', type: 'text', placeholder: 'उदा: २०६१/०१/२४ वा जन्मदेखि' },
      { name: 'addressedToNp', labelNp: 'कुन कार्यालयको लागि (ऐच्छिक)', labelEn: 'Addressed To (optional)', type: 'text', placeholder: 'खाली छोडेमा: यो जो जससँग सम्बन्धित छ' }
    ]
  },
  {
    id: 'economic_hardship',
    icon: '🏥',
    titleNp: 'आर्थिक विपन्न / उपचार सिफारिस',
    titleEn: 'Economic Hardship / Medical',
    descNp: 'अस्पताल उपचार छुट, छात्रवृत्ति वा सहायताको लागि',
    uploadGuideNp: [
      'आवेदकको नागरिकताको फोटो',
      'अस्पतालको पुर्जा / मेडिकल रिपोर्ट वा कलेज/स्कुलको पत्र (AI ले रोग र अस्पताल आफै पढ्नेछ)'
    ],
    supportingDoc: {
      titleNp: 'अस्पतालको पुर्जा / रिपोर्ट वा पत्र (सिफारिस गरिएको)',
      titleEn: 'Hospital Report / School Letter',
      hintNp: 'यो फोटो राखेमा रोग र अस्पतालको नाम टाइप गर्नु पर्दैन'
    },
    extraFields: [
      { name: 'purposeDetailNp', labelNp: 'रोग / कारण (के को लागि?)', labelEn: 'Illness / Purpose', type: 'text', placeholder: 'उदा: क्यान्सर उपचार / छात्रवृत्ति' },
      { name: 'targetOfficeNp', labelNp: 'अस्पताल वा कार्यालयको नाम', labelEn: 'Hospital / Office Name', type: 'text', placeholder: 'उदा: भक्तपुर क्यान्सर अस्पताल' },
      { name: 'patientRelationNp', labelNp: 'बिरामीको नाम र नाता (आफै भए खाली)', labelEn: 'Patient Name & Relation (blank if self)', type: 'text', placeholder: 'उदा: आमा किरण देवी' }
    ]
  },
  {
    id: 'electricity_meter',
    icon: '⚡',
    titleNp: 'विद्युत / कृषि मिटर सिफारिस',
    titleEn: 'Electricity / Agro Meter',
    descNp: 'घरायसी वा कृषि विद्युत मिटर जडानको लागि',
    uploadGuideNp: [
      'आवेदकको नागरिकताको फोटो',
      'जग्गाधनी लालपुर्जाको फोटो (AI ले कित्ता नं. र वडा आफै पढ्नेछ)'
    ],
    supportingDoc: {
      titleNp: 'लालपुर्जाको फोटो (सिफारिस गरिएको)',
      titleEn: 'Land Lalpurja Photo',
      hintNp: 'लालपुर्जा राखेमा कित्ता नं. आफै भरिनेछ'
    },
    extraFields: [
      {
        name: 'meterTypeNp',
        labelNp: 'मिटरको किसिम',
        labelEn: 'Meter Type',
        type: 'select',
        options: ['घरायसी विद्युत मिटर', 'कृषि विद्युत मिटर', 'थ्री फेज विद्युत मिटर'],
        defaultValue: 'घरायसी विद्युत मिटर'
      },
      { name: 'kittaNo', labelNp: 'जग्गाको कित्ता नं. (लालपुर्जा नराखेमा)', labelEn: 'Kitta No. (optional)', type: 'text', placeholder: 'उदा: ४५२' },
      { name: 'formerWardNp', labelNp: 'साविक वडा नं. (भएमा)', labelEn: 'Former Ward No. (optional)', type: 'text', placeholder: 'उदा: ८' }
    ]
  },
  {
    id: 'same_person',
    icon: '✍️',
    titleNp: 'दुई नाम एकै व्यक्ति सिफारिस',
    titleEn: 'Same Person Verification',
    descNp: 'कागजातमा नाम फरक परेमा एउटै व्यक्ति प्रमाणित',
    uploadGuideNp: [
      'नागरिकताको फोटो',
      'फरक नाम भएको अर्को कागजातको फोटो (जन्म दर्ता / मार्कसिट / पासपोर्ट — AI ले नाम र नं. आफै पढ्नेछ)'
    ],
    supportingDoc: {
      titleNp: 'फरक नाम भएको अर्को कागजातको फोटो (सिफारिस गरिएको)',
      titleEn: 'Other Document (Different Name)',
      hintNp: 'जन्म दर्ता, मार्कसिट वा पासपोर्टको फोटो राख्नुहोस्'
    },
    extraFields: [
      { name: 'otherDocNameNp', labelNp: 'अर्को कागजातमा भएको नाम (ऐच्छिक)', labelEn: 'Name on Other Document', type: 'text', placeholder: 'उदा: अमर श्रेष्ठ' },
      { name: 'otherDocTypeNp', labelNp: 'अर्को कागजातको नाम र नं.', labelEn: 'Other Document Type & No.', type: 'text', placeholder: 'उदा: जन्म दर्ता नं. ६४' },
      { name: 'addressedToNp', labelNp: 'पेश गर्ने कार्यालय', labelEn: 'Target Office', type: 'text', placeholder: 'उदा: श्री जिल्ला प्रशासन कार्यालय, सुनसरी' }
    ]
  },
  {
    id: 'marriage_verify',
    icon: '💍',
    titleNp: 'विवाह प्रमाणित सिफारिस',
    titleEn: 'Marriage Verification',
    descNp: 'सामाजिक परम्परा अनुसार विवाह भएको प्रमाणित',
    uploadGuideNp: [
      'आवेदकको नागरिकताको फोटो',
      'पति वा पत्नीको नागरिकताको फोटो (AI ले उहाँको नाम र बुवाको नाम आफै पढ्नेछ)'
    ],
    supportingDoc: {
      titleNp: 'पति वा पत्नीको नागरिकताको फोटो (सिफारिस गरिएको)',
      titleEn: "Spouse's Citizenship Photo",
      hintNp: 'पति/पत्नीको नागरिकता राखेमा विवरण आफै भरिनेछ'
    },
    extraFields: [
      { name: 'marriageDateBs', labelNp: 'विवाह मिति (वि.सं.)', labelEn: 'Marriage Date (BS)', type: 'text', placeholder: 'उदा: २०७८/०१/०९' },
      { name: 'spouseNameNp', labelNp: 'पति वा पत्नीको नाम (फोटो नराखेमा)', labelEn: "Spouse's Name (if no photo)", type: 'text', placeholder: 'उदा: जानकी चौधरी' },
      { name: 'spouseFatherNp', labelNp: 'पति/पत्नीको बुवाको नाम (ऐच्छिक)', labelEn: "Spouse's Father Name", type: 'text', placeholder: '' },
      { name: 'grandfatherNameNp', labelNp: 'आफ्नो हजुरबुवाको नाम (ऐच्छिक)', labelEn: "Grandfather's Name", type: 'text', placeholder: '' }
    ]
  },
  {
    id: 'english_relationship',
    icon: '🌐',
    titleNp: 'नाता प्रमाणित (English)',
    titleEn: 'Relationship Verification (English)',
    descNp: 'परिवारको नागरिकता/जन्म दर्ता अपलोड वा विवरण भरेर अंग्रेजी नाता प्रमाणित बनाउनुहोस्',
    showOnQr: true,
    multiFamilyDocs: true,
    relationshipLang: 'en',
    uploadSlots: {
      frontTitleNp: '१. आवेदकको नागरिकताको अगाडि/पछाडि फोटो (Applicant Citizenship)',
      frontHintNp: 'आवेदकको नागरिकता फोटो राख्नुहोस् (तल नाम र नं. भरेमा फोटो नभए पनि हुन्छ)',
      backTitleNp: '२. आवेदकको राष्ट्रिय परिचयपत्र / पासपोर्ट (NID / Passport — ऐच्छिक)',
      backHintNp: 'भएमा राख्नुहोस् — NID र Passport नं. AI ले आफै पढ्नेछ'
    },
    uploadGuideNp: [
      'आवेदकको नागरिकता (फोटो खिच्नुहोस् वा तल नाम र नागरिकता नं. भर्नुहोस्)',
      'परिवारका सदस्यको नागरिकता/जन्म दर्ता फोटो खिच्नुहोस् — विवरण भरेमा AI खर्च लाग्दैन र तुरुन्तै तयार हुन्छ',
      'नाबालक (Minor) को लागि फोटो नराखी "+ नाबालक थप्नुहोस्" थिचेर नाम (र भएमा जन्म दर्ता नं.) मात्र राख्न मिल्छ'
    ],
    supportingDoc: null,
    extraFields: [
      { name: 'passportNo', labelNp: 'Passport No. (पासपोर्ट नं. — ऐच्छिक)', labelEn: 'Passport Number (optional)', type: 'text', placeholder: 'e.g. PA4300440' },
      { name: 'nidNo', labelNp: 'National ID No. (राष्ट्रिय परिचयपत्र नं. — ऐच्छिक)', labelEn: 'NID Number (optional)', type: 'text', placeholder: 'e.g. 618-373-844-9' },
      { name: 'formerWardEn', labelNp: 'साविक वडा नं. (Former Ward No. — e.g. 7 or 8)', labelEn: 'Former Ward No. before Ward 2 (optional)', type: 'text', placeholder: '7' },
      { name: 'grandfatherNameEn', labelNp: 'Grandfather Name (हजुरबुवाको अंग्रेजी नाम — ऐच्छिक)', labelEn: "Grandfather's Full Name", type: 'text', placeholder: 'e.g. Mr. Hikmat Khan' }
    ]
  },
  {
    id: 'nepali_relationship',
    icon: '👨‍👩‍👧‍👦',
    titleNp: 'नाता प्रमाणित (नेपाली)',
    titleEn: 'Relationship Verification (Nepali)',
    descNp: 'परिवारको नागरिकता/जन्म दर्ता अपलोड वा विवरण भरेर नेपाली नाता प्रमाणित बनाउनुहोस्',
    showOnQr: true,
    multiFamilyDocs: true,
    relationshipLang: 'ne',
    uploadSlots: {
      frontTitleNp: '१. आवेदकको नागरिकताको अगाडिको फोटो (Applicant Citizenship)',
      frontHintNp: 'आवेदकको नागरिकता फोटो राख्नुहोस् (तल नाम र नं. भरेमा फोटो नभए पनि हुन्छ)',
      backTitleNp: '२. आवेदकको नागरिकताको पछाडिको फोटो (ऐच्छिक)',
      backHintNp: 'ऐच्छिक — थप विवरणको लागि भएमा राख्नुहोस्'
    },
    uploadGuideNp: [
      'आवेदकको नागरिकता (फोटो खिच्नुहोस् वा तल नेपाली नाम र नागरिकता नं. भर्नुहोस्)',
      'परिवारका सदस्यको नागरिकता/जन्म दर्ता फोटो खिच्नुहोस् — विवरण भरेमा AI नचलाई तुरुन्तै तयार हुन्छ',
      'नाबालक (Minor) को लागि फोटो नराखी "+ नाबालक थप्नुहोस्" थिचेर नाम (र भएमा जन्म दर्ता नं.) मात्र राख्न मिल्छ'
    ],
    supportingDoc: null,
    extraFields: [
      { name: 'formerWardNp', labelNp: 'साविक वडा नं. (ऐच्छिक)', labelEn: 'Former Ward No. (optional)', type: 'text', placeholder: 'उदा: ७' },
      { name: 'grandfatherNameNp', labelNp: 'हजुरबुवाको नाम, थर (ऐच्छिक)', labelEn: "Grandfather's Name (Nepali)", type: 'text', placeholder: 'उदा: श्री राम प्रसाद यादव' }
    ]
  }
];

function getServiceById(id) {
  return SERVICES.find((s) => s.id === id) || SERVICES[0];
}

module.exports = {
  SERVICES,
  getServiceById
};
