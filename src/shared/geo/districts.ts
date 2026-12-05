// Official English spellings with Bangla names. Population: approximate 2022 census, thousands.
export interface District {
  name: string
  nameBn: string
  division: string
  populationK: number
  /** Longitude and latitude of the middle of its largest area, for map labels. */
  center: [number, number]
}

const d = (
  name: string,
  nameBn: string,
  division: string,
  populationK: number,
  lng: number,
  lat: number,
): District => ({
  name,
  nameBn,
  division,
  populationK,
  center: [lng, lat],
})

export const DISTRICTS: readonly District[] = [
  d('Bagerhat', 'বাগেরহাট', 'Khulna', 1613, 89.76, 22.52),
  d('Bandarban', 'বান্দরবান', 'Chattogram', 481, 92.36, 21.81),
  d('Barguna', 'বরগুনা', 'Barishal', 1011, 90.12, 22.14),
  d('Barishal', 'বরিশাল', 'Barishal', 2570, 90.31, 22.8),
  d('Bhola', 'ভোলা', 'Barishal', 1933, 90.71, 22.37),
  d('Bogura', 'বগুড়া', 'Rajshahi', 3734, 89.38, 24.82),
  d('Brahmanbaria', 'ব্রাহ্মণবাড়িয়া', 'Chattogram', 3306, 91.08, 23.95),
  d('Chandpur', 'চাঁদপুর', 'Chattogram', 2636, 90.78, 23.28),
  d('Chapainawabganj', 'চাঁপাইনবাবগঞ্জ', 'Rajshahi', 1835, 88.26, 24.72),
  d('Chattogram', 'চট্টগ্রাম', 'Chattogram', 9170, 91.86, 22.44),
  d('Chuadanga', 'চুয়াডাঙ্গা', 'Khulna', 1234, 88.85, 23.61),
  d("Cox's Bazar", 'কক্সবাজার', 'Chattogram', 2823, 92.07, 21.47),
  d('Cumilla', 'কুমিল্লা', 'Chattogram', 6212, 91.03, 23.44),
  d('Dhaka', 'ঢাকা', 'Dhaka', 14734, 90.25, 23.79),
  d('Dinajpur', 'দিনাজপুর', 'Rangpur', 3315, 88.79, 25.63),
  d('Faridpur', 'ফরিদপুর', 'Dhaka', 2163, 89.84, 23.48),
  d('Feni', 'ফেনী', 'Chattogram', 1649, 91.41, 23.0),
  d('Gaibandha', 'গাইবান্ধা', 'Rangpur', 2563, 89.51, 25.3),
  d('Gazipur', 'গাজীপুর', 'Dhaka', 5263, 90.45, 24.1),
  d('Gopalganj', 'গোপালগঞ্জ', 'Dhaka', 1295, 89.9, 23.11),
  d('Habiganj', 'হবিগঞ্জ', 'Sylhet', 2358, 91.43, 24.37),
  d('Jamalpur', 'জামালপুর', 'Mymensingh', 2500, 89.85, 24.97),
  d('Jashore', 'যশোর', 'Khulna', 3076, 89.17, 23.09),
  d('Jhalokathi', 'ঝালকাঠি', 'Barishal', 661, 90.18, 22.57),
  d('Jhenaidah', 'ঝিনাইদহ', 'Khulna', 2005, 89.09, 23.49),
  d('Joypurhat', 'জয়পুরহাট', 'Rajshahi', 956, 89.08, 25.09),
  d('Khagrachhari', 'খাগড়াছড়ি', 'Chattogram', 714, 91.95, 23.17),
  d('Khulna', 'খুলনা', 'Khulna', 2614, 89.46, 22.58),
  d('Kishoreganj', 'কিশোরগঞ্জ', 'Dhaka', 3267, 90.94, 24.38),
  d('Kurigram', 'কুড়িগ্রাম', 'Rangpur', 2329, 89.69, 25.79),
  d('Kushtia', 'কুষ্টিয়া', 'Khulna', 2149, 89.02, 23.92),
  d('Lakshmipur', 'লক্ষ্মীপুর', 'Chattogram', 1938, 90.86, 22.9),
  d('Lalmonirhat', 'লালমনিরহাট', 'Rangpur', 1428, 89.24, 26.06),
  d('Madaripur', 'মাদারীপুর', 'Dhaka', 1293, 90.16, 23.22),
  d('Magura', 'মাগুরা', 'Khulna', 1033, 89.43, 23.44),
  d('Manikganj', 'মানিকগঞ্জ', 'Dhaka', 1558, 89.95, 23.84),
  d('Meherpur', 'মেহেরপুর', 'Khulna', 705, 88.71, 23.79),
  d('Moulvibazar', 'মৌলভীবাজার', 'Sylhet', 2123, 91.91, 24.48),
  d('Munshiganj', 'মুন্সীগঞ্জ', 'Dhaka', 1625, 90.42, 23.53),
  d('Mymensingh', 'ময়মনসিংহ', 'Mymensingh', 5899, 90.43, 24.7),
  d('Naogaon', 'নওগাঁ', 'Rajshahi', 2784, 88.75, 24.9),
  d('Narail', 'নড়াইল', 'Khulna', 788, 89.58, 23.13),
  d('Narayanganj', 'নারায়ণগঞ্জ', 'Dhaka', 3909, 90.58, 23.72),
  d('Narsingdi', 'নরসিংদী', 'Dhaka', 2584, 90.77, 24.0),
  d('Natore', 'নাটোর', 'Rajshahi', 1859, 89.09, 24.38),
  d('Netrokona', 'নেত্রকোনা', 'Mymensingh', 2324, 90.85, 24.87),
  d('Nilphamari', 'নীলফামারী', 'Rangpur', 2092, 88.93, 26.02),
  d('Noakhali', 'নোয়াখালী', 'Chattogram', 3625, 91.12, 22.81),
  d('Pabna', 'পাবনা', 'Rajshahi', 2909, 89.39, 24.05),
  d('Panchagarh', 'পঞ্চগড়', 'Rangpur', 1179, 88.58, 26.28),
  d('Patuakhali', 'পটুয়াখালী', 'Barishal', 1727, 90.41, 22.31),
  d('Pirojpur', 'পিরোজপুর', 'Barishal', 1198, 89.99, 22.53),
  d('Rajbari', 'রাজবাড়ী', 'Dhaka', 1189, 89.56, 23.73),
  d('Rajshahi', 'রাজশাহী', 'Rajshahi', 2915, 88.65, 24.47),
  d('Rangamati', 'রাঙ্গামাটি', 'Chattogram', 647, 92.28, 22.83),
  d('Rangpur', 'রংপুর', 'Rangpur', 3169, 89.24, 25.65),
  d('Satkhira', 'সাতক্ষীরা', 'Khulna', 2196, 89.12, 22.51),
  d('Shariatpur', 'শরীয়তপুর', 'Dhaka', 1294, 90.41, 23.25),
  d('Sherpur', 'শেরপুর', 'Mymensingh', 1501, 90.07, 25.08),
  d('Sirajganj', 'সিরাজগঞ্জ', 'Rajshahi', 3357, 89.6, 24.39),
  d('Sunamganj', 'সুনামগঞ্জ', 'Sylhet', 2695, 91.35, 24.94),
  d('Sylhet', 'সিলেট', 'Sylhet', 3857, 91.99, 24.92),
  d('Tangail', 'টাঙ্গাইল', 'Dhaka', 4037, 90.0, 24.36),
  d('Thakurgaon', 'ঠাকুরগাঁও', 'Rangpur', 1533, 88.35, 25.99),
]

const bnByName = new Map(DISTRICTS.map((x) => [x.name, x.nameBn]))

export function districtLabel(name: string, language: string): string {
  return language === 'bn' ? (bnByName.get(name) ?? name) : name
}
