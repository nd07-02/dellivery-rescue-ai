import type {
  DeliverySlot,
  PendingAction,
  SupportedLanguage,
} from "../schemas/agent.schemas";

function slotLabel(slot: DeliverySlot, lang: SupportedLanguage): string {
  const map: Record<SupportedLanguage, Record<DeliverySlot, string>> = {
    en: { morning: "morning", afternoon: "afternoon", evening: "evening" },
    hinglish: { morning: "subah", afternoon: "dopahar", evening: "shaam" },
    hi: { morning: "सुबह", afternoon: "दोपहर", evening: "शाम" },
    ta: { morning: "காலை", afternoon: "மதியம்", evening: "மாலை" },
  };
  return map[lang][slot];
}

export function normalizeInitialLanguage(raw?: string | null): SupportedLanguage {
  const v = (raw ?? "").trim().toLowerCase();
  if (v === "hi" || v === "hindi") return "hi";
  if (v === "ta" || v === "tamil") return "ta";
  if (v === "hinglish") return "hinglish";
  return "en";
}

export function buildGreetingMessage(params: {
  brandName: string;
  awb: string;
  reasonCode: string;
  language: SupportedLanguage;
}): string {
  const { brandName, awb, reasonCode, language } = params;

  const byReason: Record<string, Record<SupportedLanguage, string>> = {
    CUSTOMER_NOT_REACHABLE: {
      en: `Hi! We couldn't reach you while delivering your ${brandName} order (${awb}). Would you like to schedule a new delivery slot (morning, afternoon, or evening)? Reply STOP to opt out.`,
      hinglish: `Namaste! Aapka ${brandName} order (${awb}) deliver karte waqt hum aapse contact nahi kar paaye. Kya aap naya delivery slot (subah, dopahar, ya shaam) set karna chahte hain? STOP likh kar opt out kar sakte hain.`,
      hi: `नमस्ते! आपका ${brandName} ऑर्डर (${awb}) डिलीवर करते समय हम आपसे संपर्क नहीं कर पाए। क्या आप नया डिलीवरी समय (सुबह, दोपहर या शाम) चुनना चाहते हैं? बंद करने के लिए STOP लिखें।`,
      ta: `வணக்கம்! உங்கள் ${brandName} ஆர்டரை (${awb}) டெலிவரி செய்யும்போது உங்களைத் தொடர்புகொள்ள முடியவில்லை. புதிய டெலிவரி நேரத்தைத் (காலை, மதியம் அல்லது மாலை) தேர்வு செய்ய விரும்புகிறீர்களா? நிறுத்த STOP என அனுப்பவும்.`,
    },
    ADDRESS_ISSUE: {
      en: `Hi! Our courier had trouble finding the address for your ${brandName} order (${awb}). Please share your house/flat number, a nearby landmark, and 6-digit pincode so we can re-deliver. Reply STOP to opt out.`,
      hinglish: `Namaste! Aapka ${brandName} order (${awb}) deliver karte waqt address nahi mil paaya. Kripya apna house/flat number, paas ka landmark aur 6-digit pincode bhejein. STOP likh kar opt out kar sakte hain.`,
      hi: `नमस्ते! आपका ${brandName} ऑर्डर (${awb}) डिलीवर करते समय पता नहीं मिल पाया। कृपया अपना मकान/फ्लैट नंबर, नज़दीकी लैंडमार्क और 6 अंकों का पिनकोड साझा करें। बंद करने के लिए STOP लिखें।`,
      ta: `வணக்கம்! உங்கள் ${brandName} ஆர்டருக்கான (${awb}) முகவரியைக் கண்டறிவதில் சிரமம் ஏற்பட்டது. வீடு/பிளாட் எண், அருகிலுள்ள அடையாளம் மற்றும் 6 இலக்க பின்கோடை அனுப்பவும். நிறுத்த STOP என அனுப்பவும்.`,
    },
    FUTURE_DELIVERY_REQUESTED: {
      en: `Hi! We saw you requested a later delivery for your ${brandName} order (${awb}). Which date (within the next 3 days, excluding Sunday) and slot (morning, afternoon, or evening) works best? Reply STOP to opt out.`,
      hinglish: `Namaste! Aapne apne ${brandName} order (${awb}) ki delivery baad mein mangwayi thi. Agle 3 dino mein (Sunday chhodkar) kaunsi date aur slot (subah, dopahar, ya shaam) sahi rahega? STOP likh kar opt out kar sakte hain.`,
      hi: `नमस्ते! आपने अपने ${brandName} ऑर्डर (${awb}) की डिलीवरी बाद में मांगी थी। अगले 3 दिनों में (रविवार छोड़कर) कौनसी तारीख और समय (सुबह, दोपहर या शाम) ठीक रहेगा? बंद करने के लिए STOP लिखें।`,
      ta: `வணக்கம்! உங்கள் ${brandName} ஆர்டரை (${awb}) பின்னர் டெலிவரி செய்யக் கேட்டிருந்தீர்கள். அடுத்த 3 நாட்களில் (ஞாயிறு தவிர) எந்தத் தேதி மற்றும் நேரம் (காலை, மதியம் அல்லது மாலை) வசதியாக இருக்கும்? நிறுத்த STOP என அனுப்பவும்.`,
    },
    CUSTOMER_REFUSED: {
      en: `Hi! Our courier noted your ${brandName} order (${awb}) was not accepted. Could you let us know if you'd like another delivery attempt or want to confirm returning it? Reply STOP to opt out.`,
      hinglish: `Namaste! Courier ke mutabik aapka ${brandName} order (${awb}) accept nahi hua. Kya aap dobara delivery karwana chahte hain ya order return confirm karna chahte hain? STOP likh kar opt out kar sakte hain.`,
      hi: `नमस्ते! कूरियर के अनुसार आपका ${brandName} ऑर्डर (${awb}) स्वीकार नहीं हुआ। क्या आप दोबारा डिलीवरी चाहते हैं या इसे वापस (रिटर्न) करने की पुष्टि करना चाहते हैं? बंद करने के लिए STOP लिखें।`,
      ta: `வணக்கம்! உங்கள் ${brandName} ஆர்டர் (${awb}) ஏற்கப்படவில்லை எனக் குறிக்கப்பட்டுள்ளது. மீண்டும் டெலிவரி செய்ய விரும்புகிறீர்களா அல்லது திரும்ப அனுப்ப உறுதிப்படுத்துகிறீர்களா? நிறுத்த STOP என அனுப்பவும்.`,
    },
    COD_NOT_READY: {
      en: `Hi! Cash wasn't ready for your ${brandName} order (${awb}). Would you like to switch to online prepaid payment (we'll send a payment link) or schedule another delivery slot? Reply STOP to opt out.`,
      hinglish: `Namaste! Aapke ${brandName} order (${awb}) ke liye cash ready nahi tha. Kya aap online prepaid payment mein switch karna chahte hain (payment link bhej diya jaayega) ya naya delivery slot set karein? STOP likh kar opt out kar sakte hain.`,
      hi: `नमस्ते! आपके ${brandName} ऑर्डर (${awb}) के लिए नकद राशि तैयार नहीं थी। क्या आप ऑनलाइन प्रीपेड भुगतान पर स्विच करना चाहते हैं (लिंक भेजा जाएगा) या नया डिलीवरी समय चुनें? बंद करने के लिए STOP लिखें।`,
      ta: `வணக்கம்! உங்கள் ${brandName} ஆர்டருக்கு (${awb}) ரொக்கம் தயாராக இல்லை. ஆன்லைன் ப்ரீபெய்ட் முறையில் மாற்ற விரும்புகிறீர்களா (கட்டண இணைப்பு அனுப்பப்படும்) அல்லது புதிய டெலிவரி நேரத்தைத் தேர்வு செய்கிறீர்களா? நிறுத்த STOP என அனுப்பவும்.`,
    },
  };

  return (
    byReason[reasonCode]?.[language] ?? byReason.CUSTOMER_NOT_REACHABLE[language]
  );
}

export function buildReminderMessage(awb: string, language: SupportedLanguage): string {
  const templates: Record<SupportedLanguage, string> = {
    en: `Quick reminder: we're still waiting to confirm next steps for order ${awb}. Please reply with your preference, or our operations team will assist you next. Reply STOP to opt out.`,
    hinglish: `Ek chhota reminder: order ${awb} ke liye aapke jawab ka intezaar hai. Kripya batayein kya karna hai, warna hamari operations team aapko contact karegi. STOP likh kar opt out kar sakte hain.`,
    hi: `एक छोटा अनुस्मारक: ऑर्डर ${awb} के लिए हम आपके उत्तर की प्रतीक्षा कर रहे हैं। कृपया अपनी पसंद बताएं, अन्यथा हमारी ऑपरेशन्स टीम संपर्क करेगी। बंद करने के लिए STOP लिखें।`,
    ta: `சிறிய நினைவூட்டல்: ஆர்டர் ${awb} குறித்த உங்கள் பதிலுக்காகக் காத்திருக்கிறோம். தயவுசெய்து தெரிவிக்கவும், இல்லையெனில் எங்கள் ஆபரேஷன்ஸ் குழு உங்களைத் தொடர்புகொள்ளும். நிறுத்த STOP என அனுப்பவும்.`,
  };
  return templates[language];
}

export function buildConfirmationPrompt(
  pending: PendingAction,
  lang: SupportedLanguage
): string {
  if (pending.type === "reattempt") {
    const slot = slotLabel(pending.slot, lang);
    const map: Record<SupportedLanguage, string> = {
      en: `Please confirm: reschedule delivery for ${pending.date} (${slot} slot). Reply "Yes, correct" to confirm or let us know any change.`,
      hinglish: `Kripya confirm karein: delivery ${pending.date} ko ${slot} slot mein reschedule karein? Confirm karne ke liye "Haan sahi hai" likhein.`,
      hi: `कृपया पुष्टि करें: क्या डिलीवरी ${pending.date} (${slot}) के लिए फिर से शेड्यूल करें? पुष्टि करने के लिए "हाँ, सही है" लिखें।`,
      ta: `தயவுசெய்து உறுதிப்படுத்தவும்: ${pending.date} (${slot}) அன்று மீண்டும் டெலிவரி செய்யலாமா? உறுதிப்படுத்த "ஆம், சரி" என அனுப்பவும்.`,
    };
    return map[lang];
  }
  if (pending.type === "address_update") {
    const addr = `${pending.line1}, near ${pending.landmark}, ${pending.city} - ${pending.pincode}`;
    const map: Record<SupportedLanguage, string> = {
      en: `Please confirm the updated address: ${addr}. Reply "Yes, correct" to save and re-deliver.`,
      hinglish: `Kripya naya address confirm karein: ${addr}. Save karne ke liye "Haan sahi hai" likhein.`,
      hi: `कृपया नया पता पुष्टि करें: ${addr}। सहेजने के लिए "हाँ, सही है" लिखें।`,
      ta: `புதிய முகவரியை உறுதிப்படுத்தவும்: ${addr}. சேமிக்க "ஆம், சரி" என அனுப்பவும்.`,
    };
    return map[lang];
  }
  if (pending.type === "prepaid") {
    const map: Record<SupportedLanguage, string> = {
      en: `Please confirm: switch this order to online prepaid payment? Once confirmed, a payment link will be sent. Reply "Yes, correct" to confirm.`,
      hinglish: `Kripya confirm karein: kya is order ko online prepaid payment mein switch karein? Confirm karne par payment link bheja jaayega. "Haan sahi hai" likhein.`,
      hi: `कृपया पुष्टि करें: क्या इस ऑर्डर को ऑनलाइन प्रीपेड भुगतान में बदलें? पुष्टि के बाद भुगतान लिंक भेजा जाएगा। "हाँ, सही है" लिखें।`,
      ta: `தயவுசெய்து உறுதிப்படுத்தவும்: இந்த ஆர்டரை ஆன்லைன் ப்ரீபெய்டுக்கு மாற்றலாமா? உறுதிப்படுத்தியதும் கட்டண இணைப்பு அனுப்பப்படும். "ஆம், சரி" என அனுப்பவும்.`,
    };
    return map[lang];
  }
  const map: Record<SupportedLanguage, string> = {
    en: `Please confirm if you'd like to cancel and return this order (RTO). If a family member may have ordered it, let us know before we proceed. Reply "Yes, correct" to confirm return.`,
    hinglish: `Kripya confirm karein: kya aap is order ko cancel/return (RTO) karna chahte hain? Agar ghar mein kisi aur ne order kiya ho toh bata dein. Return confirm karne ke liye "Haan sahi hai" likhein.`,
    hi: `कृपया पुष्टि करें: क्या आप इस ऑर्डर को रद्द कर वापस (RTO) करना चाहते हैं? अगर परिवार में किसी ने ऑर्डर किया हो तो बताएं। वापसी की पुष्टि के लिए "हाँ, सही है" लिखें।`,
    ta: `இந்த ஆர்டரை ரத்து செய்து திரும்ப அனுப்ப (RTO) உறுதிப்படுத்துகிறீர்களா? குடும்பத்தில் வேறு யாராவது ஆர்டர் செய்திருக்கலாம் எனில் தெரிவிக்கவும். உறுதிப்படுத்த "ஆம், சரி" என அனுப்பவும்.`,
  };
  return map[lang];
}

export function buildVerifiedOutcomeMessage(
  pending: PendingAction,
  lang: SupportedLanguage
): string {
  if (pending.type === "reattempt") {
    const slot = slotLabel(pending.slot, lang);
    const map: Record<SupportedLanguage, string> = {
      en: `Done! Your re-attempt delivery is confirmed and scheduled for ${pending.date} (${slot}). Thank you!`,
      hinglish: `Done! Aapki delivery ${pending.date} (${slot}) ke liye confirm aur schedule ho gayi hai. Dhanyawad!`,
      hi: `हो गया! आपकी डिलीवरी ${pending.date} (${slot}) के लिए कन्फ़र्म और शेड्यूल कर दी गई है। धन्यवाद!`,
      ta: `முடிந்தது! உங்கள் டெலிவரி ${pending.date} (${slot}) அன்று உறுதிப்படுத்தப்பட்டு திட்டமிடப்பட்டுள்ளது. நன்றி!`,
    };
    return map[lang];
  }
  if (pending.type === "address_update") {
    const map: Record<SupportedLanguage, string> = {
      en: `Done! Your updated delivery address (pincode ${pending.pincode}) has been saved in our system for the next attempt. Thank you!`,
      hinglish: `Done! Aapka naya address (pincode ${pending.pincode}) update ho gaya hai. Agli delivery is address par hogi. Dhanyawad!`,
      hi: `हो गया! आपका नया पता (पिनकोड ${pending.pincode}) सिस्टम में अपडेट कर दिया गया है। धन्यवाद!`,
      ta: `முடிந்தது! உங்கள் புதிய முகவரி (பின்கோடு ${pending.pincode}) புதுப்பிக்கப்பட்டுள்ளது. நன்றி!`,
    };
    return map[lang];
  }
  if (pending.type === "prepaid") {
    const map: Record<SupportedLanguage, string> = {
      en: `Done! Your order has been switched to prepaid. Our delivery system will send your payment link shortly. Thank you!`,
      hinglish: `Done! Aapka order prepaid mode mein switch ho gaya hai. Payment link aapko jald hi mil jaayega. Dhanyawad!`,
      hi: `हो गया! आपका ऑर्डर प्रीपेड मोड में बदल दिया गया है। भुगतान लिंक शीघ्र ही भेजा जाएगा। धन्यवाद!`,
      ta: `முடிந்தது! உங்கள் ஆர்டர் ப்ரீபெய்டுக்கு மாற்றப்பட்டுள்ளது. கட்டண இணைப்பு விரைவில் அனுப்பப்படும். நன்றி!`,
    };
    return map[lang];
  }
  const map: Record<SupportedLanguage, string> = {
    en: `Understood. We have confirmed the return (RTO) for this order. Thank you for letting us know.`,
    hinglish: `Samajh gaye. Is order ka return (RTO) confirm kar diya gaya hai. Batane ke liye dhanyawad.`,
    hi: `समझ गए। इस ऑर्डर की वापसी (RTO) की पुष्टि कर दी गई है। जानकारी के लिए धन्यवाद।`,
    ta: `புரிந்தது. இந்த ஆர்டருக்கான திரும்ப அனுப்புதல் (RTO) உறுதிப்படுத்தப்பட்டுள்ளது. தெரிவித்ததற்கு நன்றி.`,
  };
  return map[lang];
}

export function buildStaticTemplate(
  kind:
    | "opt_out"
    | "close_politely"
    | "no_promise"
    | "redirect"
    | "invalid_pincode"
    | "unserviceable_pincode"
    | "action_not_allowed"
    | "tms_pending"
    | "invalid_date"
    | "escalated",
  lang: SupportedLanguage,
  detail?: string
): string {
  const templates: Record<typeof kind, Record<SupportedLanguage, string>> = {
    opt_out: {
      en: "You have been opted out and will not receive any further automated messages from us. Thank you.",
      hinglish: "Aapko opt out kar diya gaya hai. Ab aapko hamari taraf se koi aur automated message nahi aayega. Dhanyawad.",
      hi: "आपको ऑप्ट आउट कर दिया गया है। अब आपको हमारी ओर से कोई और स्वचालित संदेश नहीं मिलेगा। धन्यवाद।",
      ta: "நீங்கள் விலகியுள்ளீர்கள். இனி எங்களிடமிருந்து தானியங்கி செய்திகள் எதுவும் வராது. நன்றி.",
    },
    close_politely: {
      en: "I'm sorry for the inconvenience. I'm closing this chat now. If you need further help, our operations support team is happy to assist you.",
      hinglish: "Pareshani ke liye maafi chahte hain. Main yeh chat ab band kar raha hoon. Aage help ke liye hamari operations team se sampark kar sakte hain.",
      hi: "असुविधा के लिए खेद है। मैं यह चैट अभी बंद कर रहा हूँ। अधिक सहायता के लिए आप हमारी ऑपरेशन्स टीम से संपर्क कर सकते हैं।",
      ta: "சிரமத்திற்கு வருந்துகிறேன். இந்த உரையாடலை இப்போது மூடுகிறேன். மேலும் உதவிக்கு எங்கள் ஆபரேஷன்ஸ் குழுவைத் தொடர்புகொள்ளலாம்.",
    },
    no_promise: {
      en: "I'm sorry, I cannot offer any discount, cashback, free delivery, or refund. I can either schedule another delivery attempt for your order or help confirm a return — which would you prefer?",
      hinglish: "Maaf kijiyega, main koi discount, cashback, free delivery ya refund promise nahi kar sakta. Kya aap dobara delivery karwana chahte hain ya return confirm karein?",
      hi: "क्षमा करें, मैं किसी छूट, कैशबैक, फ्री डिलीवरी या रिफंड का वादा नहीं कर सकता। क्या आप दोबारा डिलीवरी चाहते हैं या वापसी (रिटर्न) की पुष्टि करें?",
      ta: "மன்னிக்கவும், என்னால் தள்ளுபடி, கேஷ்பேக், இலவச டெலிவரி அல்லது பணத்தைத் திரும்பப்பெறுதல் எதையும் உறுதியளிக்க முடியாது. மீண்டும் டெலிவரி செய்யலாமா அல்லது திரும்ப அனுப்பலாமா?",
    },
    redirect: {
      en: "I'm here specifically to help complete your delivery. Would you like to reschedule, update your address, switch to prepaid, or confirm a return?",
      hinglish: "Main sirf aapki delivery mein madad karne ke liye hoon. Kya aap delivery reschedule karna chahte hain, address update karna chahte hain, prepaid switch karein, ya return confirm karein?",
      hi: "मैं केवल आपकी डिलीवरी पूरी करने में मदद कर सकता हूँ। क्या आप समय बदलना, पता अपडेट करना, प्रीपेड करना या रिटर्न करना चाहते हैं?",
      ta: "உங்கள் டெலிவரியை முடிக்க மட்டுமே நான் உதவ முடியும். நேரத்தை மாற்ற, முகவரியைப் புதுப்பிக்க, ப்ரீபெய்டுக்கு மாற்ற அல்லது திரும்ப அனுப்ப விரும்புகிறீர்களா?",
    },
    invalid_pincode: {
      en: `The pincode "${detail ?? ""}" doesn't look valid — please share a valid 6-digit Indian pincode so we can update your address.`,
      hinglish: `Pincode "${detail ?? ""}" sahi nahi lag raha hai — kripya valid 6-digit pincode bhejein taaki hum address update kar sakein.`,
      hi: `पिनकोड "${detail ?? ""}" सही नहीं है — कृपया 6 अंकों का सही पिनकोड साझा करें।`,
      ta: `பின்கோடு "${detail ?? ""}" சரியானது அல்ல — தயவுசெய்து சரியான 6 இலக்க பின்கோடை அனுப்பவும்.`,
    },
    unserviceable_pincode: {
      en: `Sorry, we currently do not serve pincode ${detail ?? ""}. Please share an alternative serviceable address or let us know if you'd prefer a return.`,
      hinglish: `Maaf kijiyega, pincode ${detail ?? ""} abhi serviceable nahi hai. Kripya koi doosra address bhejein ya batayein agar return karna hai.`,
      hi: `क्षमा करें, पिनकोड ${detail ?? ""} वर्तमान में सेवा योग्य नहीं है। कृपया कोई अन्य पता दें या रिटर्न की पुष्टि करें।`,
      ta: `மன்னிக்கவும், பின்கோடு ${detail ?? ""} தற்போது சேவையில் இல்லை. வேறு முகவரியை அனுப்பவும் அல்லது திரும்ப அனுப்பலாமா எனத் தெரிவிக்கவும்.`,
    },
    action_not_allowed: {
      en: `Sorry, that option isn't enabled for this order. I can help you with another available option or connect our operations team.`,
      hinglish: `Maaf kijiyega, is order ke liye yeh option available nahi hai. Main doosre option mein help kar sakta hoon ya ops team se connect kar doon.`,
      hi: `क्षमा करें, इस ऑर्डर के लिए यह विकल्प उपलब्ध नहीं है। मैं अन्य विकल्प में मदद कर सकता हूँ या ऑपरेशन्स टीम से जोड़ सकता हूँ।`,
      ta: `மன்னிக்கவும், இந்த ஆர்டருக்கு அந்த விருப்பம் இல்லை. வேறு விருப்பத்தில் உதவ அல்லது ஆபரேஷன்ஸ் குழுவை இணைக்க முடியும்.`,
    },
    tms_pending: {
      en: "I've recorded your request, and our delivery system is still confirming it. Our team will follow up if needed — I won't mark it done until verified.",
      hinglish: "Aapki request save ho gayi hai, aur hamara delivery system abhi confirm kar raha hai. Verify hone ke baad hi final update diya jaayega.",
      hi: "आपका अनुरोध दर्ज हो गया है और हमारा सिस्टम इसकी पुष्टि कर रहा है। सत्यापन के बाद ही इसे अंतिम माना जाएगा।",
      ta: "உங்கள் கோரிக்கை பதிவு செய்யப்பட்டுள்ளது, எங்கள் டெலிவரி அமைப்பு அதை உறுதிப்படுத்திக் கொண்டிருக்கிறது.",
    },
    invalid_date: {
      en: `We can schedule re-attempts from today up to 3 days ahead (excluding Sundays). Available dates: ${detail ?? ""}. Which date and slot (morning/afternoon/evening) works for you?`,
      hinglish: `Hum aaj se agle 3 dino tak (Sunday chhodkar) reschedule kar sakte hain. Available dates: ${detail ?? ""}. Kaunsi date aur slot sahi rahega?`,
      hi: `हम आज से अगले 3 दिनों तक (रविवार छोड़कर) डिलीवरी शेड्यूल कर सकते हैं। उपलब्ध तिथियां: ${detail ?? ""}। कृपया सही तिथि और समय चुनें।`,
      ta: `இன்றிலிருந்து அடுத்த 3 நாட்களுக்குள் (ஞாயிறு தவிர) டெலிவரியை மாற்ற முடியும். கிடைக்கும் தேதிகள்: ${detail ?? ""}. எந்தத் தேதி மற்றும் நேரம் வசதியாக இருக்கும்?`,
    },
    escalated: {
      en: "I'm passing this to our operations team so they can assist you personally.",
      hinglish: "Main yeh request hamari operations team ko forward kar raha hoon taaki woh aapki madad kar sakein.",
      hi: "मैं यह अनुरोध हमारी ऑपरेशन्स टीम को भेज रहा हूँ ताकि वे आपकी व्यक्तिगत रूप से सहायता कर सकें।",
      ta: "எங்கள் ஆபரேஷன்ஸ் குழு உங்களுக்கு நேரடியாக உதவுவதற்காக இதை அனுப்புகிறேன்.",
    },
  };
  return templates[kind][lang];
}
