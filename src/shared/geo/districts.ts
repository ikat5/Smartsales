// Official English spellings with Bangla names. Population: approximate 2022 census, thousands.
export interface District {
  name: string
  nameBn: string
  division: string
  populationK: number
}

const d = (name: string, nameBn: string, division: string, populationK: number): District => ({
  name,
  nameBn,
  division,
  populationK,
})

export const DISTRICTS: readonly District[] = [
  d('Bagerhat', 'বাগেরহাট', 'Khulna', 1613),
  d('Bandarban', 'বান্দরবান', 'Chattogram', 481),
  d('Barguna', 'বরগুনা', 'Barishal', 1011),
  d('Barishal', 'বরিশাল', 'Barishal', 2570),
  d('Bhola', 'ভোলা', 'Barishal', 1933),
  d('Bogura', 'বগুড়া', 'Rajshahi', 3734),
  d('Brahmanbaria', 'ব্রাহ্মণবাড়িয়া', 'Chattogram', 3306),
  d('Chandpur', 'চাঁদপুর', 'Chattogram', 2636),
  d('Chapainawabganj', 'চাঁপাইনবাবগঞ্জ', 'Rajshahi', 1835),
  d('Chattogram', 'চট্টগ্রাম', 'Chattogram', 9170),
  d('Chuadanga', 'চুয়াডাঙ্গা', 'Khulna', 1234),
  d("Cox's Bazar", 'কক্সবাজার', 'Chattogram', 2823),
  d('Cumilla', 'কুমিল্লা', 'Chattogram', 6212),
  d('Dhaka', 'ঢাকা', 'Dhaka', 14734),
  d('Dinajpur', 'দিনাজপুর', 'Rangpur', 3315),
  d('Faridpur', 'ফরিদপুর', 'Dhaka', 2163),
  d('Feni', 'ফেনী', 'Chattogram', 1649),
  d('Gaibandha', 'গাইবান্ধা', 'Rangpur', 2563),
  d('Gazipur', 'গাজীপুর', 'Dhaka', 5263),
  d('Gopalganj', 'গোপালগঞ্জ', 'Dhaka', 1295),
  d('Habiganj', 'হবিগঞ্জ', 'Sylhet', 2358),
  d('Jamalpur', 'জামালপুর', 'Mymensingh', 2500),
  d('Jashore', 'যশোর', 'Khulna', 3076),
  d('Jhalokathi', 'ঝালকাঠি', 'Barishal', 661),
  d('Jhenaidah', 'ঝিনাইদহ', 'Khulna', 2005),
  d('Joypurhat', 'জয়পুরহাট', 'Rajshahi', 956),
  d('Khagrachhari', 'খাগড়াছড়ি', 'Chattogram', 714),
  d('Khulna', 'খুলনা', 'Khulna', 2614),
  d('Kishoreganj', 'কিশোরগঞ্জ', 'Dhaka', 3267),
  d('Kurigram', 'কুড়িগ্রাম', 'Rangpur', 2329),
  d('Kushtia', 'কুষ্টিয়া', 'Khulna', 2149),
  d('Lakshmipur', 'লক্ষ্মীপুর', 'Chattogram', 1938),
  d('Lalmonirhat', 'লালমনিরহাট', 'Rangpur', 1428),
  d('Madaripur', 'মাদারীপুর', 'Dhaka', 1293),
  d('Magura', 'মাগুরা', 'Khulna', 1033),
  d('Manikganj', 'মানিকগঞ্জ', 'Dhaka', 1558),
  d('Meherpur', 'মেহেরপুর', 'Khulna', 705),
  d('Moulvibazar', 'মৌলভীবাজার', 'Sylhet', 2123),
  d('Munshiganj', 'মুন্সীগঞ্জ', 'Dhaka', 1625),
  d('Mymensingh', 'ময়মনসিংহ', 'Mymensingh', 5899),
  d('Naogaon', 'নওগাঁ', 'Rajshahi', 2784),
  d('Narail', 'নড়াইল', 'Khulna', 788),
  d('Narayanganj', 'নারায়ণগঞ্জ', 'Dhaka', 3909),
  d('Narsingdi', 'নরসিংদী', 'Dhaka', 2584),
  d('Natore', 'নাটোর', 'Rajshahi', 1859),
  d('Netrokona', 'নেত্রকোনা', 'Mymensingh', 2324),
  d('Nilphamari', 'নীলফামারী', 'Rangpur', 2092),
  d('Noakhali', 'নোয়াখালী', 'Chattogram', 3625),
  d('Pabna', 'পাবনা', 'Rajshahi', 2909),
  d('Panchagarh', 'পঞ্চগড়', 'Rangpur', 1179),
  d('Patuakhali', 'পটুয়াখালী', 'Barishal', 1727),
  d('Pirojpur', 'পিরোজপুর', 'Barishal', 1198),
  d('Rajbari', 'রাজবাড়ী', 'Dhaka', 1189),
  d('Rajshahi', 'রাজশাহী', 'Rajshahi', 2915),
  d('Rangamati', 'রাঙ্গামাটি', 'Chattogram', 647),
  d('Rangpur', 'রংপুর', 'Rangpur', 3169),
  d('Satkhira', 'সাতক্ষীরা', 'Khulna', 2196),
  d('Shariatpur', 'শরীয়তপুর', 'Dhaka', 1294),
  d('Sherpur', 'শেরপুর', 'Mymensingh', 1501),
  d('Sirajganj', 'সিরাজগঞ্জ', 'Rajshahi', 3357),
  d('Sunamganj', 'সুনামগঞ্জ', 'Sylhet', 2695),
  d('Sylhet', 'সিলেট', 'Sylhet', 3857),
  d('Tangail', 'টাঙ্গাইল', 'Dhaka', 4037),
  d('Thakurgaon', 'ঠাকুরগাঁও', 'Rangpur', 1533),
]

const bnByName = new Map(DISTRICTS.map((x) => [x.name, x.nameBn]))

export function districtLabel(name: string, language: string): string {
  return language === 'bn' ? (bnByName.get(name) ?? name) : name
}
