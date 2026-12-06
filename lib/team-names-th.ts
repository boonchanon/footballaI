// Thai names for Premier League clubs, as used by Thai football media.
// Keyed by the provider's team id first; names are a fallback for rows without an id.

const BY_ID: Record<string, string> = {
  "80": "แมนเชสเตอร์ ซิตี้",
  "84": "ลิเวอร์พูล",
  "88": "เชลซี",
  "102": "แมนเชสเตอร์ ยูไนเต็ด",
  "141": "อาร์เซนอล",
  "164": "ท็อตแนม ฮ็อทสเปอร์",
  "3071": "บอร์นมัธ",
  "3073": "เอฟเวอร์ตัน",
  "3079": "ไบรท์ตัน",
  "3085": "ฟูแลม",
  "3086": "เบรนท์ฟอร์ด",
  "3088": "แอสตัน วิลลา",
  "3089": "น็อตติงแฮม ฟอเรสต์",
  "3094": "โคเวนทรี ซิตี้",
  "3100": "นิวคาสเซิล ยูไนเต็ด",
  "3103": "ลีดส์ ยูไนเต็ด",
  "3111": "ซันเดอร์แลนด์",
  "3119": "ฮัลล์ ซิตี้",
  "3121": "อิปสวิช ทาวน์",
  "3429": "คริสตัล พาเลซ",
}

const BY_NAME: Array<[RegExp, string]> = [
  [/man(chester)?\s*city/i, "แมนเชสเตอร์ ซิตี้"],
  [/man(chester)?\s*(united|utd)/i, "แมนเชสเตอร์ ยูไนเต็ด"],
  [/liverpool/i, "ลิเวอร์พูล"],
  [/chelsea/i, "เชลซี"],
  [/arsenal/i, "อาร์เซนอล"],
  [/tottenham|spurs/i, "ท็อตแนม ฮ็อทสเปอร์"],
  [/bournemouth/i, "บอร์นมัธ"],
  [/everton/i, "เอฟเวอร์ตัน"],
  [/brighton/i, "ไบรท์ตัน"],
  [/fulham/i, "ฟูแลม"],
  [/brentford/i, "เบรนท์ฟอร์ด"],
  [/aston\s*villa/i, "แอสตัน วิลลา"],
  [/nott/i, "น็อตติงแฮม ฟอเรสต์"],
  [/coventry/i, "โคเวนทรี ซิตี้"],
  [/newcastle/i, "นิวคาสเซิล ยูไนเต็ด"],
  [/leeds/i, "ลีดส์ ยูไนเต็ด"],
  [/sunderland/i, "ซันเดอร์แลนด์"],
  [/hull/i, "ฮัลล์ ซิตี้"],
  [/ipswich/i, "อิปสวิช ทาวน์"],
  [/crystal\s*palace/i, "คริสตัล พาเลซ"],
  [/west\s*ham/i, "เวสต์แฮม ยูไนเต็ด"],
  [/wolves|wolverhampton/i, "วูล์ฟแฮมป์ตัน"],
  [/burnley/i, "เบิร์นลีย์"],
  [/leicester/i, "เลสเตอร์ ซิตี้"],
  [/southampton/i, "เซาแธมป์ตัน"],
]

export function teamNameTh(teamId: unknown, name?: string | null) {
  const byId = BY_ID[String(teamId ?? "").trim()]
  if (byId) return byId
  const value = String(name || "")
  return BY_NAME.find(([pattern]) => pattern.test(value))?.[1] || value
}

const COUNTRIES: Record<string, string> = {
  England: "อังกฤษ", Scotland: "สกอตแลนด์", Wales: "เวลส์", "Northern Ireland": "ไอร์แลนด์เหนือ", Ireland: "ไอร์แลนด์",
  France: "ฝรั่งเศส", Spain: "สเปน", Portugal: "โปรตุเกส", Germany: "เยอรมนี", Italy: "อิตาลี", Netherlands: "เนเธอร์แลนด์",
  Belgium: "เบลเยียม", Norway: "นอร์เวย์", Sweden: "สวีเดน", Denmark: "เดนมาร์ก", Finland: "ฟินแลนด์", Iceland: "ไอซ์แลนด์",
  Switzerland: "สวิตเซอร์แลนด์", Austria: "ออสเตรีย", Poland: "โปแลนด์", "Czech Republic": "เช็ก", Czechia: "เช็ก",
  Slovakia: "สโลวาเกีย", Hungary: "ฮังการี", Croatia: "โครเอเชีย", Serbia: "เซอร์เบีย", Slovenia: "สโลวีเนีย",
  Bosnia: "บอสเนียฯ", "Bosnia and Herzegovina": "บอสเนียฯ", Albania: "แอลเบเนีย", Kosovo: "โคโซโว", Greece: "กรีซ",
  Turkey: "ตุรกี", "Türkiye": "ตุรกี", Ukraine: "ยูเครน", Romania: "โรมาเนีย", Georgia: "จอร์เจีย", Russia: "รัสเซีย",
  Brazil: "บราซิล", Argentina: "อาร์เจนตินา", Uruguay: "อุรุกวัย", Colombia: "โคลอมเบีย", Ecuador: "เอกวาดอร์",
  Paraguay: "ปารากวัย", Chile: "ชิลี", Peru: "เปรู", Venezuela: "เวเนซุเอลา", Mexico: "เม็กซิโก", USA: "สหรัฐอเมริกา",
  "United States": "สหรัฐอเมริกา", Canada: "แคนาดา", Jamaica: "จาเมกา", "Costa Rica": "คอสตาริกา", Honduras: "ฮอนดูรัส",
  Nigeria: "ไนจีเรีย", Ghana: "กานา", Senegal: "เซเนกัล", "Ivory Coast": "ไอวอรีโคสต์", "Côte d'Ivoire": "ไอวอรีโคสต์",
  Cameroon: "แคเมอรูน", Mali: "มาลี", "Burkina Faso": "บูร์กินาฟาโซ", Guinea: "กินี", Morocco: "โมร็อกโก", Algeria: "แอลจีเรีย",
  Tunisia: "ตูนิเซีย", Egypt: "อียิปต์", "DR Congo": "ดีอาร์คองโก", Congo: "คองโก", Gabon: "กาบอง", Zambia: "แซมเบีย",
  Zimbabwe: "ซิมบับเว", "South Africa": "แอฟริกาใต้", Japan: "ญี่ปุ่น", "South Korea": "เกาหลีใต้", "Korea Republic": "เกาหลีใต้",
  Australia: "ออสเตรเลีย", "New Zealand": "นิวซีแลนด์", Iran: "อิหร่าน", Israel: "อิสราเอล", Thailand: "ไทย",
}

export function countryNameTh(name?: string | null) {
  const value = String(name || "").trim()
  return COUNTRIES[value] || value
}
