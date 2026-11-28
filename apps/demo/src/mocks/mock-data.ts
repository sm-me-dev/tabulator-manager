import { StandardJalaliDateAdapter } from "@tabulator-manager/core";

export interface MockTag {
  id: number;
  title: string;
  className: string;
}

export interface MockUser {
  id: number;
  name: string;
  email: string;
  role: string;
  department_title: string;
  status: "active" | "inactive" | "pending";
  score: number;
  progress: number;
  is_verified: boolean;
  tags: MockTag[];
  profile_url: string;
  avatar: string;
  banner: string;
  notes: string | null;
  jalali_date: string;
  created_at: string;
}

export interface MockOrderUser {
  id: number;
  name: string;
  email: string;
  role: string;
}

export interface MockOrder {
  id: number;
  order_number: string;
  user_id: number;
  user: MockOrderUser;
  customer: string;
  customer_tier: "gold" | "silver" | "bronze";
  amount: number;
  completion: number;
  status: "completed" | "processing" | "cancelled";
  is_urgent: boolean;
  locked: boolean;
  tracking_url: string | null;
  doc_slug: string;
  items_count: number;
  tags: MockTag[];
  order_date: string;
  ordered_at: string;
}

export interface MockOrderItem {
  id: number;
  order_id: number;
  sku: string;
  product_name: string;
  qty: number;
  unit_price: number;
  line_total: number;
  fulfilled: boolean;
}

export const USER_CHOICES = {
  status: [
    { id: "active", text: "فعال", title: "فعال", className: "success" },
    { id: "inactive", text: "غیرفعال", title: "غیرفعال", className: "danger" },
    { id: "pending", text: "در انتظار", title: "در انتظار", className: "warning" },
  ],
  role: [
    { id: "Admin", text: "Admin", title: "Admin", className: "danger" },
    { id: "Engineer", text: "Engineer", title: "Engineer", className: "primary" },
    { id: "Designer", text: "Designer", title: "Designer", className: "info" },
    { id: "Product Manager", text: "Product Manager", title: "Product Manager", className: "warning" },
    { id: "Lead Architect", text: "Lead Architect", title: "Lead Architect", className: "dark" },
    { id: "QA Analyst", text: "QA Analyst", title: "QA Analyst", className: "secondary" },
  ],
  is_verified: [
    { id: "true", text: "تاییدشده", title: "تاییدشده", className: "success" },
    { id: "false", text: "تاییدنشده", title: "تاییدنشده", className: "danger" },
  ],
};

export const ORDER_CHOICES = {
  status: [
    { id: "completed", text: "تکمیل‌شده", title: "تکمیل‌شده", className: "success" },
    { id: "processing", text: "در حال پردازش", title: "در حال پردازش", className: "warning" },
    { id: "cancelled", text: "لغوشده", title: "لغوشده", className: "danger" },
  ],
  customer_tier: [
    { id: "gold", text: "طلایی", title: "طلایی", className: "warning" },
    { id: "silver", text: "نقره‌ای", title: "نقره‌ای", className: "info" },
    { id: "bronze", text: "برنزی", title: "برنزی", className: "secondary" },
  ],
};

const jalaliAdapter = new StandardJalaliDateAdapter();
const ROLES = ["Admin", "Engineer", "Designer", "Product Manager", "Lead Architect", "QA Analyst"];
const DEPARTMENTS = ["Core Platform", "Commerce Engine", "Design Systems", "Infrastructure", "Security", "Analytics"];
const USER_STATUSES = ["active", "active", "active", "inactive", "pending"] as const;
const FIRST_NAMES = ["Sarah", "Alex", "Elena", "Marcus", "Kaveh", "Roya", "David", "Zara", "Nima", "Chloe", "Liam", "Fatemeh"];
const LAST_NAMES = ["Chen", "Vance", "Rostami", "Sterling", "Tehrani", "Miller", "Rad", "Kim", "Moradi", "Taylor", "Nazari", "Novak"];
const ORDER_STATUSES = ["completed", "completed", "processing", "cancelled"] as const;
const TIERS = ["gold", "silver", "bronze"] as const;
const PRODUCT_NAMES = ["Enterprise License", "API Gateway Node", "Audit Log Archive", "Dedicated Runner", "SSO Connector"];

const BOUNDARY_DATES: Record<number, [string, string]> = {
  0: ["1403/01/01", "09:30:00"],
  1: ["1403/08/15", "14:45:00"],
  2: ["1403/12/30", "23:15:00"],
  3: ["1404/01/01", "08:00:00"],
  4: ["1402/12/29", "18:00:00"],
};

const SVG_AVATAR =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" rx="8" fill="#0f766e"/><text x="20" y="25" font-size="14" text-anchor="middle" fill="#ffffff" font-family="sans-serif">TM</text></svg>'
  );

const SVG_BANNER =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" rx="6" fill="#1e293b"/><text x="60" y="25" font-size="12" text-anchor="middle" fill="#38bdf8" font-family="sans-serif">Banner</text></svg>'
  );

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function createInitialUsers(): MockUser[] {
  return Array.from({ length: 65 }, (_, i) => {
    const id = i + 1;
    const fn = FIRST_NAMES[i % FIRST_NAMES.length];
    const ln = LAST_NAMES[(i * 3) % LAST_NAMES.length];
    const role = ROLES[i % ROLES.length];
    const dept = DEPARTMENTS[i % DEPARTMENTS.length];
    const status = USER_STATUSES[i % USER_STATUSES.length];
    const score = i === 0 ? 0 : 40 + ((i * 17) % 60);
    const progress = i === 0 ? 15 : (i * 23) % 101;
    const isVerified = i % 4 !== 0;

    let jalaliDate: string;
    let timePart: string;
    if (BOUNDARY_DATES[i]) {
      [jalaliDate, timePart] = BOUNDARY_DATES[i];
    } else {
      const day = 1 + (i % 28);
      const month = 1 + (i % 9);
      jalaliDate = `1403/${pad2(month)}/${pad2(day)}`;
      timePart = "12:00:00";
    }

    const greg = jalaliAdapter.toGregorian(jalaliDate) ?? "2024-03-20";
    const createdAt = `${greg} ${timePart}`;

    const notes =
      i === 0
        ? "Review 100% SLA & Team_Alpha"
        : i === 1
          ? "<script>alert('xss')</script>Verified Lead"
          : i % 7 === 0
            ? null
            : `Squad ${dept} #${id}`;

    return {
      id,
      name: `${fn} ${ln}`,
      email: `${fn.toLowerCase()}.${ln.toLowerCase()}${id}@company.internal`,
      role,
      department_title: dept,
      status,
      score,
      progress,
      is_verified: isVerified,
      tags: [
        { id: 1 + (i % 3), title: dept, className: status === "active" ? "success" : "info" },
        { id: 10 + (i % 4), title: role, className: "primary" },
      ],
      profile_url: `https://example.test/users/${id}`,
      avatar: SVG_AVATAR,
      banner: SVG_BANNER,
      notes,
      jalali_date: jalaliDate,
      created_at: createdAt,
    };
  });
}

function createInitialOrdersAndItems(users: MockUser[]): { orders: MockOrder[]; orderItems: MockOrderItem[] } {
  const orders: MockOrder[] = [];
  const orderItems: MockOrderItem[] = [];
  let itemId = 1;

  for (let i = 0; i < 50; i++) {
    const id = 1001 + i;
    const user = users[i % users.length];
    const amount = i === 0 ? 0 : 150 + ((i * 83) % 4500);
    const status = ORDER_STATUSES[i % ORDER_STATUSES.length];
    const completion = [100, 100, 62, 20][i % 4];
    const tier = TIERS[i % TIERS.length];

    let orderDate: string;
    let timePart: string;
    if (BOUNDARY_DATES[i]) {
      [orderDate, timePart] = BOUNDARY_DATES[i];
    } else {
      const day = 1 + ((i * 3) % 28);
      const month = 1 + (i % 8);
      orderDate = `1403/${pad2(month)}/${pad2(day)}`;
      timePart = "12:00:00";
    }

    const greg = jalaliAdapter.toGregorian(orderDate) ?? "2024-03-20";
    const orderedAt = `${greg} ${timePart}`;
    const itemsCount = 2 + (i % 3);

    for (let k = 0; k < itemsCount; k++) {
      const qty = 1 + ((i + k) % 4);
      const unitPrice = 100 + (((i + 1) * (k + 1) * 45) % 900);
      orderItems.push({
        id: itemId++,
        order_id: id,
        sku: `SKU-${String(id).padStart(4, "0")}-${k + 1}`,
        product_name: PRODUCT_NAMES[(i + k) % PRODUCT_NAMES.length],
        qty,
        unit_price: unitPrice,
        line_total: qty * unitPrice,
        fulfilled: k % 2 === 0,
      });
    }

    orders.push({
      id,
      order_number: `ORD-2026-${1000 + i}`,
      user_id: user.id,
      user: { id: user.id, name: user.name, email: user.email, role: user.role },
      customer: user.name,
      customer_tier: tier,
      amount,
      completion,
      status,
      is_urgent: i % 3 === 0,
      locked: id === 1005,
      tracking_url: i % 6 === 5 ? null : `https://example.test/orders/${id}`,
      doc_slug: `invoice-${id}`,
      items_count: itemsCount,
      tags: [
        { id, title: tier.toUpperCase(), className: tier === "gold" ? "warning" : "info" },
      ],
      order_date: orderDate,
      ordered_at: orderedAt,
    });
  }

  return { orders, orderItems };
}

export const MOCK_USERS: MockUser[] = createInitialUsers();
const initialOrdersBundle = createInitialOrdersAndItems(MOCK_USERS);
export const MOCK_ORDERS: MockOrder[] = initialOrdersBundle.orders;

let liveMockUsers: MockUser[] = structuredClone(MOCK_USERS);
let liveMockOrders: MockOrder[] = structuredClone(MOCK_ORDERS);
let liveMockOrderItems: MockOrderItem[] = structuredClone(initialOrdersBundle.orderItems);
let recoverAttemptCounter = 0;

export function getMockUsersStore(): MockUser[] {
  return liveMockUsers;
}

export function getMockOrdersStore(): MockOrder[] {
  return liveMockOrders;
}

export function getMockOrderItemsStore(): MockOrderItem[] {
  return liveMockOrderItems;
}

export function resetMockStore(): { users: number; orders: number } {
  liveMockUsers = createInitialUsers();
  const bundle = createInitialOrdersAndItems(liveMockUsers);
  liveMockOrders = bundle.orders;
  liveMockOrderItems = bundle.orderItems;
  recoverAttemptCounter = 0;
  return { users: liveMockUsers.length, orders: liveMockOrders.length };
}

export function nextRecoverAttempt(explicitAttempt?: number): number {
  if (explicitAttempt && explicitAttempt > 0) {
    return explicitAttempt;
  }
  recoverAttemptCounter += 1;
  return recoverAttemptCounter;
}

export function resetRecoverAttempt(): void {
  recoverAttemptCounter = 0;
}
