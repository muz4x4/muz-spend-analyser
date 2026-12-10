// Built-in categories and Australian merchant keywords.
// Learned rules (from the user's answers) always take priority over these.

export const CATEGORIES = [
  { id: 'groceries', name: 'Groceries', color: '--s1' },
  { id: 'eating', name: 'Cafés, eating out & pubs', color: '--s2' },
  { id: 'travel', name: 'Travel & accommodation', color: '--s3' },
  { id: 'transport', name: 'Fuel, car & transport', color: '--s4' },
  { id: 'shopping', name: 'Shopping', color: '--s5' },
  { id: 'home', name: 'Home & hardware', color: '--s6' },
  { id: 'bills', name: 'Bills & subscriptions', color: '--s7' },
  { id: 'alcohol', name: 'Alcohol & bottle shops', color: '--s8' },
  { id: 'health', name: 'Health & fitness', color: '--other' },
  { id: 'fun', name: 'Entertainment & activities', color: '--other' },
  { id: 'family', name: 'Gifts, family & donations', color: '--other' },
  { id: 'fees', name: 'Bank fees & charges', color: '--other' },
  { id: 'other', name: 'Other spending', color: '--other' },
  { id: 'invest', name: 'Investments & savings', color: '--other', excluded: true },
  { id: 'income', name: 'Income', color: '--other', excluded: true },
  { id: 'transfer', name: 'Transfers between my accounts', color: '--other', excluded: true },
];

// [keyword (uppercase, matched at a word start), category]. Longer keywords win.
export const KEYWORDS = [
  // Groceries
  ['WOOLWORTHS', 'groceries'], ['COLES', 'groceries'], ['ALDI', 'groceries'], ['IGA', 'groceries'],
  ['FOODWORKS', 'groceries'], ['FOODLAND', 'groceries'], ['HARRIS FARM', 'groceries'], ['DRAKES', 'groceries'],
  ['SPAR', 'groceries'], ['COSTCO', 'groceries'], ['MEATS', 'groceries'], ['BUTCHER', 'groceries'],
  ['FRUIT', 'groceries'], ['GREENGROCER', 'groceries'], ['SUPERMARKET', 'groceries'],   ['GENERAL STO', 'groceries'], ['GENERAL STORE', 'groceries'],
  // Eating out, cafés, pubs
  ['CAFE', 'eating'], ['KAFE', 'eating'], ['COFFEE', 'eating'], ['ESPRESSO', 'eating'], ['BAKERY', 'eating'],
  ['BAKEHOUSE', 'eating'], ['PATISSERIE', 'eating'], ['RESTAURANT', 'eating'], ['RES ', 'eating'], ['KITCHEN', 'eating'],
  ['BISTRO', 'eating'], ['TAVERN', 'eating'], ['HOTEL', 'eating'], ['PUB', 'eating'], ['INN', 'eating'], ['BAR', 'eating'],
  ['RSL', 'eating'], ['WORKERS CLUB', 'eating'], ['LEAGUES CLUB', 'eating'], ['BOWLS CLUB', 'eating'],
  ['SUSHI', 'eating'], ['PIZZA', 'eating'], ['KEBAB', 'eating'], ['NOODLE', 'eating'], ['THAI', 'eating'],
  ['DUMPLING', 'eating'], ['BURGER', 'eating'], ['GELATO', 'eating'], ['DONUT', 'eating'], ['TAKEAWAY', 'eating'],
  ['MCDONALDS', 'eating'], ['KFC', 'eating'], ['HUNGRY JACK', 'eating'], ['SUBWAY', 'eating'], ['DOMINOS', 'eating'],
  ['GUZMAN', 'eating'], ['GRILLD', 'eating'], ['NANDO', 'eating'], ['STARBUCKS', 'eating'], ['GLORIA JEANS', 'eating'],
  ['COFFEE CLUB', 'eating'], ['BOOST JUICE', 'eating'], ['ZAMBRERO', 'eating'], ['OPORTO', 'eating'],
  ['POKE', 'eating'], ['GRILL', 'eating'], ['BARGRILL', 'eating'], ['TAPAS', 'eating'], ['BRASSERIE', 'eating'], ['DINER', 'eating'], ['EATERY', 'eating'], ['CANTEEN', 'eating'], ['CARVERY', 'eating'], ['SEAFOOD', 'eating'], ['FISH', 'eating'], ['CHICKEN', 'eating'],   ['UBER EATS', 'eating'], ['MENULOG', 'eating'], ['DOORDASH', 'eating'],   ['DOUGH', 'eating'], ['ITALIAN', 'eating'], ['SPICE', 'eating'],   // Alcohol
  ['BWS', 'alcohol'], ['DAN MURPHY', 'alcohol'], ['LIQUOR', 'alcohol'], ['LIQUORLAND', 'alcohol'], ['BOTTLE', 'alcohol'],
  ['CELLARS', 'alcohol'], ['WINE', 'alcohol'], ['BREWERY', 'alcohol'], ['BREWING', 'alcohol'], ['DISTILLERY', 'alcohol'],
  ['FIRST CHOICE', 'alcohol'], ['WINE SELECTORS', 'alcohol'],
  // Fuel, car & transport
  ['AMPOL', 'transport'], ['CALTEX', 'transport'], ['BP ', 'transport'], ['SHELL', 'transport'], ['7-ELEVEN', 'transport'],
  ['UNITED PETROLEUM', 'transport'], ['PETROLEUM', 'transport'], ['PETROL', 'transport'], ['FUEL', 'transport'],
  ['FUELS', 'transport'], ['PUMA', 'transport'], ['LIBERTY', 'transport'], ['METRO PETROLEUM', 'transport'],
  ['OTR', 'transport'], ['ROADHOUSE', 'transport'], ['AUTOBARN', 'transport'], ['SUPERCHEAP', 'transport'],
  ['REPCO', 'transport'], ['BOB JANE', 'transport'], ['ULTRATUNE', 'transport'], ['MIDAS', 'transport'],
  ['TYRE', 'transport'], ['TYRES', 'transport'], ['AUTO ELECTRICAL', 'transport'], ['AUTO', 'transport'], ['MOTORS', 'transport'],
  ['CAR WASH', 'transport'], ['CAR SPA', 'transport'], ['PARKING', 'transport'], ['SECURE PARKING', 'transport'],
  ['WILSON PARKING', 'transport'], ['UBER', 'transport'], ['DIDI', 'transport'], ['TAXI', 'transport'], ['13CABS', 'transport'],
  ['TRANSLINK', 'transport'], ['GO CARD', 'transport'], ['OPAL', 'transport'], ['MYKI', 'transport'], ['LINKT', 'transport'],
  ['TRANSURBAN', 'transport'], ['FERRIES', 'transport'], ['FERRY', 'transport'], ['QLD TRANSPORT', 'transport'], ['RACQ', 'transport'],
  ['NRMA', 'transport'], ['MARINE', 'transport'],   // Travel & accommodation
  ['CARAVAN', 'travel'], ['TOURIST PARK', 'travel'], ['TOURIS', 'travel'], ['HOLIDAY PARK', 'travel'], ['CAMPING', 'travel'],
  ['CAMPGROUND', 'travel'], ['MOTEL', 'travel'], ['RESORT', 'travel'], ['HYATT', 'travel'], ['IBIS', 'travel'],
  ['NOVOTEL', 'travel'], ['MERCURE', 'travel'], ['HILTON', 'travel'], ['MARRIOTT', 'travel'], ['QUEST', 'travel'],
  ['AIRBNB', 'travel'], ['BOOKING.COM', 'travel'], ['EXPEDIA', 'travel'], ['WOTIF', 'travel'], ['STAYZ', 'travel'],
  ['QANTAS', 'travel'], ['VIRGIN AUST', 'travel'], ['JETSTAR', 'travel'], ['REX ', 'travel'], ['BONZA', 'travel'],
  ['NATIONAL PARK', 'travel'], ['QPWS', 'travel'], ['PARKS', 'travel'], ['ADVENTURE', 'travel'], ['DISCOVERY', 'travel'],
  ['HOLIDAY', 'travel'],   // Shopping
  ['KMART', 'shopping'], ['TARGET', 'shopping'], ['BIG W', 'shopping'], ['MYER', 'shopping'], ['DAVID JONES', 'shopping'],
  ['UNIQLO', 'shopping'], ['BONDS', 'shopping'], ['COTTON ON', 'shopping'], ['JB HI', 'shopping'], ['HARVEY NORMAN', 'shopping'],
  ['THE GOOD GUYS', 'shopping'], ['GOOD GUYS', 'shopping'], ['OFFICEWORKS', 'shopping'], ['APPLIANCES ONLINE', 'shopping'],
  ['CATCH.COM', 'shopping'], ['AMAZON', 'shopping'], ['EBAY', 'shopping'], ['TEMU', 'shopping'], ['SHEIN', 'shopping'],
  ['ANACONDA', 'shopping'], ['BCF', 'shopping'], ['REBEL', 'shopping'], ['KATHMANDU', 'shopping'], ['MACPAC', 'shopping'],
  ['TACKLE', 'shopping'], ['OUTLET', 'shopping'], ['RM WILLIAMS', 'shopping'], ['PETER JACKSON', 'shopping'],
  ['STRAND', 'shopping'], ['NEWSAGENCY', 'shopping'], ['BOOKS', 'shopping'], ['DYMOCKS', 'shopping'], ['PETBARN', 'shopping'],
  ['MALL', 'shopping'], ['MAKEUP', 'shopping'], ['MECCA', 'shopping'], ['SEPHORA', 'shopping'],
    // Home & hardware
  ['BUNNINGS', 'home'], ['MITRE 10', 'home'], ['HOME HARDWARE', 'home'], ['TOTAL TOOLS', 'home'], ['IKEA', 'home'],
  ['FANTASTIC FURNITURE', 'home'], ['FREEDOM', 'home'], ['OZDESIGN', 'home'], ['ADAIRS', 'home'], ['SPOTLIGHT', 'home'],
  ['BED BATH', 'home'], ['PILLOW TALK', 'home'], ['TEMPLE & WEBSTER', 'home'], ['HARDWARE', 'home'],
  ['NURSERY', 'home'], ['PLUMB', 'home'], ['ELECTRIC', 'home'],
  // Bills & subscriptions
  ['STARLINK', 'bills'], ['TELSTRA', 'bills'], ['OPTUS', 'bills'], ['VODAFONE', 'bills'], ['AUSSIE BROADBAND', 'bills'],
  ['TPG', 'bills'], ['IINET', 'bills'], ['BELONG', 'bills'], ['AMAYSIM', 'bills'], ['BOOST MOBILE', 'bills'],
  ['ORIGIN', 'bills'], ['AGL', 'bills'], ['ENERGYAUSTRALIA', 'bills'], ['ALINTA', 'bills'], ['RED ENERGY', 'bills'],
  ['ENERGEX', 'bills'], ['ERGON', 'bills'], ['URBAN UTILITIES', 'bills'], ['COUNCIL', 'bills'], ['COUN ', 'bills'],
  ['NETFLIX', 'bills'], ['SPOTIFY', 'bills'], ['STAN.COM', 'bills'], ['DISNEY', 'bills'], ['BINGE', 'bills'], ['KAYO', 'bills'],
  ['YOUTUBE', 'bills'], ['APPLE.COM', 'bills'], ['GOOGLE', 'bills'], ['MICROSOFT', 'bills'], ['ADOBE', 'bills'],
  ['DROPBOX', 'bills'], ['CHATGPT', 'bills'], ['OPENAI', 'bills'], ['ANTHROPIC', 'bills'], ['CLAUDE.AI', 'bills'],
  ['INSURANCE', 'bills'], ['NRMA INS', 'bills'], ['RACQ INS', 'bills'], ['SUNCORP', 'bills'], ['AAMI', 'bills'],
  ['BUDGET DIRECT', 'bills'], ['YOUI', 'bills'], ['MEDIBANK', 'bills'], ['BUPA', 'bills'], ['HCF', 'bills'], ['NIB', 'bills'],
  ['ATO ', 'bills'], ['TAX OFFICE', 'bills'], ['REGO', 'bills'], ['REGISTRATION', 'bills'],
  // Health & fitness
  ['PHARMACY', 'health'], ['CHEMIST', 'health'], ['PRICELINE', 'health'], ['TERRYWHITE', 'health'], ['MEDICAL', 'health'],
  ['DOCTOR', 'health'], ['DENTAL', 'health'], ['DENTIST', 'health'], ['PHYSIO', 'health'], ['OPTOMETRIST', 'health'],
  ['SPECSAVERS', 'health'], ['PATHOLOGY', 'health'], ['HOSPITAL ', 'health'], ['GYM', 'health'], ['FITNESS', 'health'],
  ['ANYTIME FIT', 'health'], ['SQUASH', 'health'], ['YOGA', 'health'], ['PILATES', 'health'], ['SWIM', 'health'],
  ['MASSAGE', 'health'], ['HAIR', 'health'], ['BARBER', 'health'],
  // Entertainment & activities
  ['CINEMA', 'fun'], ['EVENT CINEMAS', 'fun'], ['HOYTS', 'fun'], ['TICKETEK', 'fun'], ['TICKETMASTER', 'fun'],
  ['TICKETS', 'fun'], ['SCENIC WORLD', 'fun'], ['MUSEUM', 'fun'], ['GALLERY', 'fun'], ['ZOO', 'fun'], ['AQUARIUM', 'fun'],
  ['SAILING', 'fun'], ['GOLF', 'fun'], ['BOWLING', 'fun'], ['STEAM', 'fun'],
  ['PLAYSTATION', 'fun'], ['NINTENDO', 'fun'],
  // Donations & family
  ['DONATION', 'family'], ['CHARITY', 'family'], ['RED CROSS', 'family'], ['SALVATION', 'family'], ['UNICEF', 'family'],
  ['WORLD VISION', 'family'], ['COMPASSION', 'family'],   // Investments
  ['IG AUSTRALIA', 'invest'], ['COMMSEC', 'invest'], ['SELFWEALTH', 'invest'], ['STAKE', 'invest'], ['RAIZ', 'invest'],
  ['SPACESHIP', 'invest'], ['PEARLER', 'invest'], ['VANGUARD', 'invest'], ['COINSPOT', 'invest'], ['SWYFTX', 'invest'],
  ['INDEPENDENT RESERVE', 'invest'], ['SUPERANNUATION', 'invest'],
];

// Payment-processor prefixes that hide the real merchant name.
export const PREFIXES = /^(SQ|ZLR|EZI|NXT|SMP|PAYMATE|TICKETS|LS|SP|PP|IZ|TST|DNH|CKO|PAYPAL|GPAY|LSP|SUMUP|ZELLER|HLO|LIGHTSPEED|WWW\.ALHGROUP\.COM|WWW)\s?\*\s?|^(LS|SP|SQ)\s+(?=\S)/i;
