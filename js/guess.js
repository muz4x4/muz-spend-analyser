// Best guesses from a payee's name, made on the device (no internet).
// Each kind of shop has words that suggest it, and words that find the matching category
// in your own list (so it works with any set of categories). A guess always needs your review.

const K = (words, cat, conf = 'medium') => ({ re: new RegExp(words), cat: new RegExp(cat, 'i'), conf });

const KINDS = [
  K('\\bSERVO\\b|PETROL|\\bFUEL|ROADHOUSE|CALTEX|AMPOL|\\bBP\\b|\\bSHELL\\b|7.?ELEVEN|\\bMOBIL\\b|\\bPUMA\\b|LIBERTY OIL|\\bUNITED PETROL|\\bGULF\\b|\\bOTR\\b|EG AUSTRALIA|SERVICE STATION', 'fuel|petrol'),
  K('MOTEL|\\bHOTEL\\b.*\\b(ROOM|ACCOM)|RESORT|LODGE|\\bINN\\b.*ACCOM|APARTMENTS|HOLIDAY (PARK|HOMES|RENT)|CARAVAN PARK|TOURIST PARK|\\bBIG4\\b|CABINS|\\bB ?& ?B\\b|BACKPACKERS|\\bYHA\\b|HOSTEL|AIRBNB|BOOKING|EXPEDIA|WOTIF|AGODA|STAYZ|QANTAS|JETSTAR|VIRGIN AUST|REX AIR|AIRLINE|FLIGHT', 'accommodation|travel|holiday|flight'),
  K('CAMPGROUND|CAMPING|CAMP ?SITE|NATIONAL PARK|PARKS (AND|&) WILDLIFE|QLD PARKS|NSW PARKS|PARKS VIC|\\bBCF\\b|ANACONDA|KATHMANDU|TENTWORLD|SNOWYS|MACPAC', 'camp|outdoor'),
  K('WOOLWORTHS|\\bCOLES\\b|\\bALDI\\b|\\bIGA\\b|FOODLAND|FOODWORKS|SUPA ?IGA|HARRIS FARM|DRAKES|COSTCO|SUPERMARKET|GROCER|BUTCHER|\\bMEATS?\\b|FRUIT|PRODUCE|GREENGROCER|FISH MARKET|SEAFOOD|DELICATESSEN|\\bNQR\\b|SPUDSHED', 'grocer|supermarket'),
  K('\\bBWS\\b|DAN MURPHY|LIQUOR|BOTTLE ?SHOP|BOTTLE ?O|CELLARS?\\b|WINERY|WINES\\b|DISTILLERY|BREWERY|FIRST CHOICE', 'alcohol|liquor|wine'),
  K('CAFE|COFFEE|ESPRESSO|ROAST|BAKERY|BAKEHOUSE|PATISSERIE|RESTAURANT|BISTRO|BRASSERIE|TRATTORIA|PIZZ|BURGER|SUSHI|RAMEN|NOODLE|DUMPLING|THAI|INDIAN|CURRY|KEBAB|CHICKEN|\\bGRILL|\\bBBQ\\b|TAVERN|\\bPUB\\b|HOTEL|BAR & |\\bBAR\\b|EATERY|KITCHEN|CANTEEN|DINER|TAKEAWAY|TAKE AWAY|FISH (AND|&|N) CHIPS|GELAT|ICE CREAM|DONUT|JUICE|SMOOTHIE|\\bRSL\\b|BOWLS CLUB|LEAGUES CLUB|SURF CLUB|MCDONALD|\\bKFC\\b|HUNGRY JACK|SUBWAY|DOMINO|GUZMAN|ZAMBRERO|NANDO|GRILL.D|OPORTO|RED ROOSTER|STARBUCKS|GLORIA JEAN|MUFFIN BREAK|BOOST JUICE|UBER ?EATS|DOORDASH|MENULOG', 'dining|cafe|takeaway|restaurant|eating out|meals'),
  K('CHEMIST|PHARMAC|TERRY ?WHITE|PRICELINE|AMCAL|BLOOMS|MEDICAL|MEDICINE|CLINIC|DOCTOR|\\bGP\\b|SURGERY|HOSPITAL|PATHOLOGY|RADIOLOGY|IMAGING|X.?RAY|DENTAL|DENTIST|ORTHODONT|PHYSIO|CHIRO|OSTEO|PODIATR|OPTOM|SPECSAVERS|OPTICAL|AUDIOLOG|PSYCHOLOG|MASSAGE THERAP', 'medical|health|pharmacy|doctor'),
  K('\\bGYM\\b|FITNESS|ANYTIME|\\bF45\\b|FERNWOOD|PILATES|YOGA|CROSSFIT|AQUATIC|SWIM', 'gym|fitness|sport'),
  K('BARBER|\\bHAIR|SALON|BEAUTY|NAILS?\\b|\\bSPA\\b|COSMETIC|SEPHORA|MECCA', 'hair|beauty|personal care|grooming'),
  K('MECHANIC|AUTOMOTIVE|AUTO ?(ELEC|REPAIR|CENTRE|PARTS)|TYRE|SMASH REPAIR|PANEL BEAT|ULTRA ?TUNE|BOB JANE|AUTOBARN|SUPER ?CHEAP|REPCO|BEAUREPAIRES|MIDAS|MYCAR|4X4|OFF ?ROAD|BATTERY WORLD', 'servic|repair|tyre|maintenance|vehicle|car\\b'),
  K('PARKING|CAR ?PARK|SECURE ?PARK|WILSON|LINKT|E.?TOLL|TOLL|CAR ?WASH|CAR SPA', 'toll|parking'),
  K('UBER(?! ?EATS)|TAXI|\\bCABS?\\b|DIDI|OLA CABS|TRANSLINK|\\bGO CARD\\b|\\bOPAL\\b|\\bMYKI\\b|FERRY|CITYCAT|BUS LINES|\\bRAIL\\b|TRANSPORT FOR', 'uber|taxi|transport|ride'),
  K('BUNNINGS|MITRE ?10|HARDWARE|TIMBER|PLUMB|ELECTRIC(AL|IAN)|PAINT|NURSERY|GARDEN|LANDSCAP|POOL|IKEA|FURNITURE|FURNISH|HARVEY NORMAN|GOOD GUYS|JB ?HI|BED ?BATH|ADAIRS|PILLOW TALK|FANTASTIC FURN|AMART|BEDS?\\b|MATTRESS|CURTAIN|BLINDS|FLOOR|APPLIANCE|LOCKSMITH|PEST', 'renovat|furni|hardware|garden|home|house|maintenance|equipment|tools'),
  K('CLOTH|APPAREL|FASHION|SHOES?\\b|FOOTWEAR|BOOTS|JEANS|UNIQLO|COTTON ON|COUNTRY ROAD|MYER|DAVID JONES|KMART|TARGET|BIG W|BONDS|RIVERS|LOWES|RM WILLIAMS|KATHMANDU|PAIRS|SPORTS ?POWER|REBEL|TEMU|SHEIN|ZARA|H ?& ?M', 'cloth|shopping|apparel'),
  K('TICKET|CINEMA|EVENT|HOYTS|THEATRE|CONCERT|STADIUM|MUSEUM|GALLERY|\\bZOO\\b|AQUARIUM|THEME PARK|DREAMWORLD|MOVIE ?WORLD|SEA ?WORLD|WET.?N.?WILD|BOWLING|GOLF|MINI GOLF|TOURS?\\b|CRUISES?\\b|ADVENTURE|ATTRACTION|ENTRY FEE|ADMISSION', 'event|entertain|leisure|activit|recreation|tour'),
  K('TELSTRA|OPTUS|VODAFONE|\\bTPG\\b|AUSSIE BROADBAND|IINET|BELONG|AMAYSIM|BOOST MOBILE|SUPERLOOP|LEAPTEL|ALDI MOBILE|FELIX', 'phone|internet|mobile|telco'),
  K('XERO|MYOB|QUICKBOOKS|INTUIT|CANVA|SHOPIFY|SQUARESPACE|WIX\\.COM|GODADDY|ZOOM\\.US|ATLASSIAN|SLACK|HUBSPOT|MAILCHIMP|DEPUTY|TANDA', 'software|subscri|app'),
  K('NETFLIX|SPOTIFY|STAN\\b|BINGE|KAYO|DISNEY|PARAMOUNT|FOXTEL|AUDIBLE|PATREON|ADOBE|MICROSOFT|DROPBOX|ICLOUD|APPLE\\.COM|GOOGLE|YOUTUBE|OPENAI|CHATGPT|ANTHROPIC|CLAUDE|SUBSCRIPTION|PRIME VIDEO', 'subscri|app|streaming|software'),
  K('VET\\b|VETERINAR|PET\\b|PETS\\b|PETBARN|PET CIRCLE|PETSTOCK|ANIMAL|KENNEL|GROOM', 'pet|animal'),
  K('NEWSAGEN|OFFICEWORKS|STATIONER|BOOKS?\\b|DYMOCKS|QBD|POST OFFICE|AUSTRALIA POST|AUSPOST|\\bLPO\\b', 'stationer|office|post|shopping|book'),
  K('SCHOOL|COLLEGE|UNIVERSITY|TAFE|TUITION|EDUCATION|CHILDCARE|CHILD CARE|KINDY|KINDERGARTEN', 'educat|school|child'),
  K('CHURCH|DONAT|CHARITY|FOUNDATION|RED CROSS|SALVATION|VINNIES|LIFELINE|UNICEF|WORLD VISION|COMPASSION|OXFAM', 'donat|giving|charit|church'),
];

const GENERIC = /^(OTHER|UNCATEGORISED|UNKNOWN)/i;

/**
 * Make a guesser for a set of categories. cats: Map of id → { id, name, group, cls }.
 * Returns guess(t) → { cat, conf } or null. Only money out, and only living or capital categories.
 */
export function makeGuesser(cats, skip = new Set()) {
  const all = [...cats.values()].filter(c => (c.cls === 'living') && !skip.has(c.id) && !GENERIC.test(c.name));
  // Business accounts guess only from Business categories; household from the rest.
  const BIZ = /^business/i;
  const sides = { home: all.filter(c => !BIZ.test(c.group)), biz: all.filter(c => BIZ.test(c.group)) };
  const make = list => {
    // Try each word in order (the first is the best fit): category names first, then group names.
    // Insurance, rego and tax are never guessed from a shop name.
    const ok = list.filter(c => !/insur|rego|registration|\btax/i.test(c.name));
    const pick = re => {
      for (const w of re.source.split('|')) {
        const r = new RegExp(w, 'i');
        const c = ok.find(x => r.test(x.name)) || ok.find(x => r.test(x.group));
        if (c) return c;
      }
      return null;
    };
    return KINDS.map(k => ({ ...k, to: pick(k.cat) })).filter(k => k.to);
  };
  const maps = { home: make(sides.home), biz: make(sides.biz) };
  // Money into a business account is usually a sale or fee paid by a customer.
  const bizIncome = [...cats.values()].filter(c => c.cls === 'income' && BIZ.test(c.group));
  const sales = bizIncome.find(c => /sale|fee|takings|revenue/i.test(c.name)) || bizIncome[0];
  return (t, biz) => {
    if (!t._d || t._d.kind === 'internal') return null;
    if (t.cents > 0) return biz && sales ? { cat: sales.id, conf: 'low' } : null;
    if (t.cents === 0) return null;
    const s = `${t._P} ${t._F}`;
    for (const k of maps[biz ? 'biz' : 'home']) if (k.re.test(s)) return { cat: k.to.id, conf: t._d.kind === 'card' ? k.conf : 'low' };
    return null;
  };
}
