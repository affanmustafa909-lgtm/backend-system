import { randomBytes } from "node:crypto";
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  OnModuleInit,
} from "@nestjs/common";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type {
  CreateMenuCategory,
  CreateMenuItem,
  CreateMenuItemVariant,
  PublicRestaurantMenu,
  RestaurantMenuQr,
  UpdateMenuCategory,
  UpdateMenuItem,
} from "@platform/contracts";
import { isRestaurantFamilySystemType } from "@platform/contracts";
import {
  organizations,
  platformSettings,
  popsBranches,
  popsMenuCategories,
  popsMenuItemVariants,
  popsMenuItems,
  popsSeatingSections,
  popsTables,
  type PlatformPgDb,
} from "@platform/database-pg";
import { DRIZZLE } from "../drizzle/drizzle.tokens";
import { localDateYmd } from "../guest/guest-security";
import { dineInTableLabel, findTableBooking } from "../tables/table-booking";

import type { MenuPortion } from "@platform/contracts";

function newPublicMenuSlug(): string {
  return randomBytes(9).toString("base64url");
}

function newReservationSlug(): string {
  return randomBytes(9).toString("base64url");
}

const DEFAULT_MENU: {
  category: string;
  items: {
    name: string;
    variants?: { label: string; price: number; barcode?: string; happyHour?: boolean }[];
    portion?: MenuPortion;
    price?: number;
    barcode?: string;
    happyHour?: boolean;
    featured?: boolean;
  }[];
}[] = [
  {
    category: "Mains",
    items: [
      {
        name: "Chicken Karahi",
        variants: [
          { label: "Full", price: 2890, barcode: "8901123001" },
          { label: "Half", price: 1650 },
        ],
      },
      { name: "Mutton Handi", variants: [{ label: "Half", price: 3200 }] },
      { name: "Chicken Biryani", variants: [{ label: "Plate", price: 450, happyHour: true }] },
    ],
  },
  {
    category: "Grill",
    items: [
      { name: "Seekh Kabab (6pc)", price: 980, barcode: "8901123002" },
      { name: "Malai Boti", price: 1100 },
    ],
  },
  {
    category: "Beverages",
    items: [
      { name: "Mint Margarita", price: 280 },
      { name: "Soft drink", price: 120 },
    ],
  },
  {
    category: "Sides",
    items: [{ name: "Raita", price: 80 }],
  },
  {
    category: "Combos",
    items: [{ name: "Family Combo 4", price: 4999 }],
  },
];

/** Shahryar Ice Cream (Toba Tek Singh) — flyer prices. Only seeded when branch menu is empty. */
const ICE_CREAM_MENU: {
  category: string;
  sortOrder: number;
  imageUrl: string;
  items: { name: string; secondaryName?: string; price: number; featured?: boolean; imageUrl: string }[];
}[] = [
  {
    category: "Flavors",
    sortOrder: 10,
    imageUrl: "https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=400&q=60",
    items: [
      { name: "Kulfa", secondaryName: "قلفہ", price: 70, featured: true, imageUrl: "https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=400&q=60" },
      { name: "Pista", secondaryName: "پستہ", price: 70, featured: true, imageUrl: "https://images.unsplash.com/photo-1501443762994-82bd5dace89a?auto=format&fit=crop&w=400&q=60" },
      { name: "Chocolate", secondaryName: "چاکلیٹ", price: 70, featured: true, imageUrl: "https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=400&q=60" },
      { name: "Chaska", secondaryName: "چسکا", price: 70, featured: true, imageUrl: "https://images.unsplash.com/photo-1488900128323-21503983a07e?auto=format&fit=crop&w=400&q=60" },
      { name: "Mango", secondaryName: "مینگو", price: 70, featured: true, imageUrl: "https://images.unsplash.com/photo-1546173159-315724a31696?auto=format&fit=crop&w=400&q=60" },
      { name: "Tutti Frutti", secondaryName: "ٹوٹی فروٹی", price: 70, featured: true, imageUrl: "https://images.unsplash.com/photo-1633933358116-a27b902fad35?auto=format&fit=crop&w=400&q=60" },
      { name: "Orange", secondaryName: "اورنج فلیور", price: 70, featured: true, imageUrl: "https://images.unsplash.com/photo-1497034825429-c343d7c6a68f?auto=format&fit=crop&w=400&q=60" },
      { name: "Vanilla", secondaryName: "ونیلا فلیور", price: 70, featured: true, imageUrl: "https://images.unsplash.com/photo-1570197788417-0e82375c9371?auto=format&fit=crop&w=400&q=60" },
    ],
  },
  {
    category: "Cones",
    sortOrder: 20,
    imageUrl: "https://images.unsplash.com/photo-1497034825429-c343d7c6a68f?auto=format&fit=crop&w=400&q=60",
    items: [
      { name: "Single Cone Scoop", secondaryName: "سنگل کون", price: 80, featured: true, imageUrl: "https://images.unsplash.com/photo-1497034825429-c343d7c6a68f?auto=format&fit=crop&w=400&q=60" },
      { name: "Double Cone Scoop", secondaryName: "ڈبل کون", price: 150, featured: true, imageUrl: "https://images.unsplash.com/photo-1505394033641-40c6ad1178d7?auto=format&fit=crop&w=400&q=60" },
    ],
  },
  {
    category: "Cups",
    sortOrder: 30,
    imageUrl: "https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=400&q=60",
    items: [
      { name: "One Scoop", secondaryName: "ایک اسکوپ", price: 70, featured: true, imageUrl: "https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=400&q=60" },
      { name: "Two Scoops", secondaryName: "دو اسکوپ", price: 140, imageUrl: "https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=400&q=60" },
      { name: "Three Scoops", secondaryName: "تین اسکوپ", price: 210, imageUrl: "https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=400&q=60" },
      { name: "Four Scoops", secondaryName: "چار اسکوپ", price: 280, imageUrl: "https://images.unsplash.com/photo-1563805042-7684c019e1cb?auto=format&fit=crop&w=400&q=60" },
    ],
  },
  {
    category: "Family Packs",
    sortOrder: 40,
    imageUrl: "https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&fit=crop&w=400&q=60",
    items: [
      { name: "Six Scoops", secondaryName: "چھ اسکوپ", price: 420, imageUrl: "https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&fit=crop&w=400&q=60" },
      { name: "Eight Scoops", secondaryName: "آٹھ اسکوپ", price: 560, imageUrl: "https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&fit=crop&w=400&q=60" },
      { name: "Ten Scoops", secondaryName: "دس اسکوپ", price: 700, featured: true, imageUrl: "https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&fit=crop&w=400&q=60" },
      { name: "Twelve Scoops", secondaryName: "بارہ اسکوپ", price: 840, featured: true, imageUrl: "https://images.unsplash.com/photo-1551024506-0bccd828d307?auto=format&fit=crop&w=400&q=60" },
    ],
  },
];

@Injectable()
export class MenuService implements OnModuleInit {
  constructor(@Inject(DRIZZLE) private readonly db: PlatformPgDb) {}

  onModuleInit(): void {
    void this.seedDefaultMenus().catch(() => {
      /* schema may not be ready yet */
    });
  }

  async seedDefaultMenus(): Promise<void> {
    const branches = await this.db.select().from(popsBranches);
    for (const branch of branches) {
      const systemType = await this.organizationSystemType(branch.organizationId);
      if (systemType === "ice_cream") {
        await this.seedIceCreamMenuIfMissing(branch);
      } else if (systemType === "restaurant") {
        await this.seedBranchMenuIfEmpty(branch);
      }
    }
  }

  private async organizationSystemType(organizationId: string): Promise<string> {
    const [org] = await this.db
      .select({ systemType: organizations.systemType })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    return org?.systemType ?? "restaurant";
  }

  private async seedBranchMenuIfEmpty(branch: typeof popsBranches.$inferSelect): Promise<void> {
    const existing = await this.db
      .select({ id: popsMenuCategories.id })
      .from(popsMenuCategories)
      .where(eq(popsMenuCategories.branchId, branch.id))
      .limit(1);
    if (existing.length > 0) return;

    let sort = 0;
    for (const block of DEFAULT_MENU) {
      const [cat] = await this.db
        .insert(popsMenuCategories)
        .values({
          organizationId: branch.organizationId,
          branchId: branch.id,
          name: block.category,
          sortOrder: sort++,
        })
        .returning();
      if (!cat) continue;

      let itemSort = 0;
      for (const item of block.items) {
        const variants = item.variants ?? [];
        const basePrice = variants.length > 0 ? variants[0].price : (item.price ?? 0);
        const [row] = await this.db
          .insert(popsMenuItems)
          .values({
            organizationId: branch.organizationId,
            branchId: branch.id,
            categoryId: cat.id,
            name: item.name,
            portion: variants.length > 0 ? null : (item.portion ?? null),
            pricePkr: basePrice,
            barcode: variants.length > 0 ? null : (item.barcode ?? null),
            happyHour: variants.length > 0 ? false : (item.happyHour ?? false),
            featured: item.featured ?? false,
            sortOrder: itemSort++,
          })
          .returning();
        if (!row) continue;
        if (variants.length > 0) {
          await this.insertVariants(row.id, variants);
        }
      }
    }
  }

  /** Ice Cream Bar tenants: seed Shahryar-style menu only when the branch has no categories yet. */
  private async seedIceCreamMenuIfMissing(branch: typeof popsBranches.$inferSelect): Promise<void> {
    const existing = await this.db
      .select({ id: popsMenuCategories.id })
      .from(popsMenuCategories)
      .where(eq(popsMenuCategories.branchId, branch.id))
      .limit(1);
    if (existing.length > 0) return;

    for (const block of ICE_CREAM_MENU) {
      const [cat] = await this.db
        .insert(popsMenuCategories)
        .values({
          organizationId: branch.organizationId,
          branchId: branch.id,
          name: block.category,
          imageUrl: block.imageUrl,
          sortOrder: block.sortOrder,
          isActive: true,
        })
        .returning();
      if (!cat) continue;

      let itemSort = 0;
      for (const item of block.items) {
        await this.db.insert(popsMenuItems).values({
          organizationId: branch.organizationId,
          branchId: branch.id,
          categoryId: cat.id,
          name: item.name,
          secondaryName: item.secondaryName ?? null,
          imageUrl: item.imageUrl,
          pricePkr: item.price,
          featured: item.featured ?? false,
          isActive: true,
          sortOrder: itemSort++,
          discountable: true,
          simplePrice: true,
        });
      }
    }
  }

  async getBranchMenu(organizationId: string, branchCode: string) {
    const branch = await this.resolveBranch(organizationId, branchCode);
    const systemType = await this.organizationSystemType(organizationId);
    if (systemType === "ice_cream") {
      await this.seedIceCreamMenuIfMissing(branch);
    } else {
      await this.seedBranchMenuIfEmpty(branch);
    }

    const categories = await this.db
      .select()
      .from(popsMenuCategories)
      .where(
        and(
          eq(popsMenuCategories.branchId, branch.id),
          eq(popsMenuCategories.isActive, true),
        ),
      )
      .orderBy(asc(popsMenuCategories.sortOrder), asc(popsMenuCategories.name));

    const items = await this.db
      .select()
      .from(popsMenuItems)
      .where(and(eq(popsMenuItems.branchId, branch.id), eq(popsMenuItems.isActive, true)))
      .orderBy(asc(popsMenuItems.sortOrder), asc(popsMenuItems.name));

    return this.buildBranchMenu(branch.code, categories, items);
  }

  private readonly orgPublicFields = {
    id: organizations.id,
    name: organizations.name,
    status: organizations.status,
    systemType: organizations.systemType,
    publicMenuEnabled: organizations.publicMenuEnabled,
  } as const;

  /**
   * Ensures a unique public menu slug for this restaurant business (one QR for all tables).
   */
  async ensureRestaurantMenuQr(organizationId: string, preferredBranchCode?: string): Promise<RestaurantMenuQr> {
    const org = await this.requireRestaurantFamilyOrg(organizationId);
    const slug = await this.ensurePublicMenuSlug(org.id);
    const branch = await this.resolvePublicMenuBranch(organizationId, preferredBranchCode);
    const enabled = await this.readPublicMenuEnabled(organizationId);
    return {
      menuToken: slug,
      restaurantName: org.name,
      branchCode: branch.code,
      branchName: branch.name,
      path: `/m/${slug}`,
      enabled,
    };
  }

  async setPublicMenuEnabled(organizationId: string, enabled: boolean): Promise<RestaurantMenuQr> {
    await this.requireRestaurantFamilyOrg(organizationId);
    try {
      await this.db
        .update(organizations)
        .set({ publicMenuEnabled: enabled, updatedAt: new Date() })
        .where(eq(organizations.id, organizationId));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/public_menu_enabled|does not exist/i.test(msg)) {
        throw new BadRequestException("Customer menu toggle is still setting up — retry shortly");
      }
      throw err;
    }
    return this.ensureRestaurantMenuQr(organizationId);
  }

  async setPublicMenuShowBranding(
    organizationId: string,
    showBranding: boolean,
  ): Promise<{ showBranding: boolean }> {
    await this.requireRestaurantFamilyOrg(organizationId);
    await this.ensurePublicMenuShowBrandingColumn();
    try {
      await this.db
        .update(organizations)
        .set({ publicMenuShowBranding: showBranding, updatedAt: new Date() })
        .where(eq(organizations.id, organizationId));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/public_menu_show_branding|does not exist/i.test(msg)) {
        throw new BadRequestException("Branding toggle is still setting up — retry shortly");
      }
      throw err;
    }
    return { showBranding };
  }

  /** Staff: house QR + all table customer links for one branch. */
  async listCustomerMenuLinks(organizationId: string, branchCode: string) {
    const house = await this.ensureRestaurantMenuQr(organizationId, branchCode);
    const showBranding = await this.readPublicMenuShowBranding(organizationId);
    const branch = await this.resolvePublicMenuBranch(organizationId, branchCode);
    try {
      await this.db.execute(
        sql`ALTER TABLE pops_tables ADD COLUMN IF NOT EXISTS customer_qr_enabled boolean NOT NULL DEFAULT true`,
      );
    } catch {
      /* optional */
    }

    const rows = await this.db
      .select({
        id: popsTables.id,
        tableNumber: popsTables.tableNumber,
        isActive: popsTables.isActive,
        publicQrToken: popsTables.publicQrToken,
        customerQrEnabled: popsTables.customerQrEnabled,
        sectionName: popsSeatingSections.name,
      })
      .from(popsTables)
      .leftJoin(popsSeatingSections, eq(popsSeatingSections.id, popsTables.sectionId))
      .where(eq(popsTables.branchId, branch.id))
      .orderBy(asc(popsTables.sortOrder), asc(popsTables.tableNumber));

    for (const row of rows) {
      if (!row.publicQrToken) {
        try {
          const token = randomBytes(9).toString("base64url");
          await this.db
            .update(popsTables)
            .set({ publicQrToken: token })
            .where(eq(popsTables.id, row.id));
          row.publicQrToken = token;
        } catch {
          /* ignore */
        }
      }
    }

    const reservation = await this.ensureRestaurantReservationQr(organizationId, branch.code);
    const guestSecurity = await this.readGuestSecuritySettings(organizationId, branch);

    return {
      house,
      showBranding,
      tables: rows.map((row) => {
        const tableToken = row.publicQrToken?.trim() || null;
        return {
          tableId: row.id,
          tableNumber: row.tableNumber,
          sectionName: row.sectionName ?? null,
          tableToken,
          path: tableToken ? `/m/${house.menuToken}/t/${tableToken}` : null,
          enabled: row.customerQrEnabled !== false,
          isActive: row.isActive,
        };
      }),
      reservation,
      guestSecurity,
    };
  }

  private async ensureRestaurantReservationQr(organizationId: string, branchCode: string) {
    const org = await this.requireRestaurantFamilyOrg(organizationId);
    let slug: string | null = null;
    try {
      const [row] = await this.db
        .select({
          publicReservationSlug: organizations.publicReservationSlug,
          publicReservationEnabled: organizations.publicReservationEnabled,
        })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);
      slug = row?.publicReservationSlug?.trim() || null;
      if (!slug) {
        slug = newReservationSlug();
        await this.db
          .update(organizations)
          .set({ publicReservationSlug: slug, updatedAt: new Date() })
          .where(eq(organizations.id, organizationId));
      }
      const branch = await this.resolvePublicMenuBranch(organizationId, branchCode);
      return {
        reservationToken: slug,
        restaurantName: org.name,
        branchCode: branch.code,
        branchName: branch.name,
        path: `/r/${slug}`,
        enabled: row?.publicReservationEnabled !== false,
      };
    } catch {
      const branch = await this.resolvePublicMenuBranch(organizationId, branchCode);
      return {
        reservationToken: slug ?? organizationId,
        restaurantName: org.name,
        branchCode: branch.code,
        branchName: branch.name,
        path: `/r/${slug ?? organizationId}`,
        enabled: true,
      };
    }
  }

  private async readGuestSecuritySettings(
    organizationId: string,
    branch: { latitude?: string | null; longitude?: string | null; timezone?: string | null },
  ) {
    try {
      const [org] = await this.db
        .select({
          guestOrderPinHash: organizations.guestOrderPinHash,
          guestOrderPinDate: organizations.guestOrderPinDate,
          guestGeoRadiusM: organizations.guestGeoRadiusM,
          guestOrderCooldownSec: organizations.guestOrderCooldownSec,
          guestMaxOrdersPerHour: organizations.guestMaxOrdersPerHour,
        })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);
      const timezone = branch.timezone || "Asia/Karachi";
      const today = localDateYmd(timezone);
      const pinDate = org?.guestOrderPinDate ?? null;
      const pinSet = Boolean(org?.guestOrderPinHash && pinDate === today);
      return {
        pinSet,
        pinDate,
        geoRadiusM: org?.guestGeoRadiusM ?? 100,
        orderCooldownSec: org?.guestOrderCooldownSec ?? 45,
        maxOrdersPerHour: org?.guestMaxOrdersPerHour ?? 12,
        branchLatitude: branch.latitude ?? null,
        branchLongitude: branch.longitude ?? null,
        timezone,
      };
    } catch {
      return {
        pinSet: false,
        pinDate: null,
        geoRadiusM: 100,
        orderCooldownSec: 45,
        maxOrdersPerHour: 12,
        branchLatitude: null,
        branchLongitude: null,
        timezone: "Asia/Karachi",
      };
    }
  }

  private async readPublicMenuEnabled(organizationId: string): Promise<boolean> {
    try {
      const [row] = await this.db
        .select({ publicMenuEnabled: organizations.publicMenuEnabled })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);
      return row?.publicMenuEnabled !== false;
    } catch {
      return true;
    }
  }

  private async ensurePublicMenuShowBrandingColumn(): Promise<void> {
    try {
      await this.db.execute(
        sql`ALTER TABLE organizations ADD COLUMN IF NOT EXISTS public_menu_show_branding boolean NOT NULL DEFAULT true`,
      );
    } catch {
      /* optional on locked DBs */
    }
  }

  private async readPublicMenuShowBranding(organizationId: string): Promise<boolean> {
    await this.ensurePublicMenuShowBrandingColumn();
    try {
      const [row] = await this.db
        .select({ publicMenuShowBranding: organizations.publicMenuShowBranding })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);
      return row?.publicMenuShowBranding !== false;
    } catch {
      return true;
    }
  }

  /** Unauthenticated customer menu — table token unlocks guest ordering journey. */
  async getPublicRestaurantMenu(
    menuToken: string,
    tableToken?: string,
  ): Promise<PublicRestaurantMenu> {
    const token = menuToken.trim();
    if (!token) throw new NotFoundException("Menu not found");

    const org = await this.resolveOrgByMenuToken(token);
    if (!org || org.status === "deleted" || org.status === "suspended") {
      throw new NotFoundException("Menu not found");
    }
    if (!isRestaurantFamilySystemType(org.systemType)) {
      throw new NotFoundException("Menu not found");
    }

    const slug = await this.ensurePublicMenuSlug(org.id);
    const defaultBranch = await this.resolvePublicMenuBranch(org.id);
    let branchCode = defaultBranch.code;
    let branchName = defaultBranch.name;
    let tableInfo: PublicRestaurantMenu["table"] = null;
    let viewOnly = true;
    let tableStatus: "free" | "booked" = "free";
    let activeOrderRef: string | null = null;

    if (tableToken?.trim()) {
      const table = await this.resolvePublicTable(org.id, tableToken.trim());
      if (!table) throw new NotFoundException("Table QR not found");
      const tableEnabled =
        !("customerQrEnabled" in table) || table.customerQrEnabled !== false;
      if (!tableEnabled) throw new NotFoundException("This table QR link is inactive");
      tableInfo = {
        id: table.id,
        number: table.tableNumber,
        token: table.publicQrToken ?? tableToken.trim(),
      };
      viewOnly = false;
      const [tableBranch] = await this.db
        .select({ code: popsBranches.code, name: popsBranches.name })
        .from(popsBranches)
        .where(eq(popsBranches.id, table.branchId))
        .limit(1);
      if (tableBranch) {
        branchCode = tableBranch.code;
        branchName = tableBranch.name;
      }
      const booking = await findTableBooking(
        this.db,
        table.branchId,
        dineInTableLabel(table.tableNumber),
      );
      if (booking) {
        tableStatus = "booked";
        activeOrderRef = booking.orderRef?.trim() || null;
      }
    } else {
      const houseOn = await this.readPublicMenuEnabled(org.id);
      if (!houseOn) throw new NotFoundException("Customer menu link is inactive");
    }

    const menu = await this.getBranchMenu(org.id, branchCode);
    const googleReviewUrl = await this.readGoogleReviewUrl(org.id);
    const showBranding = await this.readPublicMenuShowBranding(org.id);

    let security: PublicRestaurantMenu["security"] | undefined;
    if (!viewOnly && tableInfo) {
      const [tableBranch] = await this.db
        .select({
          id: popsBranches.id,
          latitude: popsBranches.latitude,
          longitude: popsBranches.longitude,
          timezone: popsBranches.timezone,
        })
        .from(popsBranches)
        .where(
          and(eq(popsBranches.organizationId, org.id), eq(popsBranches.code, branchCode)),
        )
        .limit(1);
      const [orgSec] = await this.db
        .select({
          guestOrderPinHash: organizations.guestOrderPinHash,
          guestOrderPinDate: organizations.guestOrderPinDate,
          guestGeoRadiusM: organizations.guestGeoRadiusM,
        })
        .from(organizations)
        .where(eq(organizations.id, org.id))
        .limit(1);
      const timezone = tableBranch?.timezone || "Asia/Karachi";
      const today = localDateYmd(timezone);
      const pinRequired = Boolean(
        orgSec?.guestOrderPinHash && orgSec.guestOrderPinDate === today,
      );
      const branchLat =
        tableBranch?.latitude != null && Number.isFinite(Number(tableBranch.latitude))
          ? Number(tableBranch.latitude)
          : null;
      const branchLng =
        tableBranch?.longitude != null && Number.isFinite(Number(tableBranch.longitude))
          ? Number(tableBranch.longitude)
          : null;
      const geoRadiusM = orgSec?.guestGeoRadiusM ?? 100;
      security = {
        pinRequired,
        geoRequired: geoRadiusM > 0 && branchLat != null && branchLng != null,
        geoRadiusM,
        branchLat,
        branchLng,
      };
    }

    return {
      menuToken: slug,
      restaurantName: org.name,
      systemType: org.systemType,
      branchCode: menu.branchCode,
      branchName,
      categories: menu.categories,
      items: menu.items,
      viewOnly,
      showBranding,
      table: tableInfo,
      tableStatus,
      activeOrderRef,
      guestJourney: viewOnly
        ? undefined
        : {
            order: true,
            kitchen: true,
            status: true,
            callStaff: true,
            payment: true,
            feedback: true,
          },
      googleReviewUrl,
      paymentHint: viewOnly ? null : "Pay at table or counter — ask staff when ready",
      security,
    };
  }

  private async resolvePublicTable(organizationId: string, tableToken: string) {
    try {
      const [row] = await this.db
        .select()
        .from(popsTables)
        .where(
          and(
            eq(popsTables.organizationId, organizationId),
            eq(popsTables.publicQrToken, tableToken),
            eq(popsTables.isActive, true),
          ),
        )
        .limit(1);
      return row ?? null;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/public_qr_token|does not exist/i.test(msg)) return null;
      throw err;
    }
  }

  private async readGoogleReviewUrl(organizationId: string): Promise<string | null> {
    try {
      const [row] = await this.db
        .select({ value: platformSettings.value })
        .from(platformSettings)
        .where(eq(platformSettings.key, `org.${organizationId}.google_review_url`))
        .limit(1);
      const v = row?.value;
      if (typeof v === "string" && /^https?:\/\//i.test(v.trim())) return v.trim();
      if (v && typeof v === "object" && "url" in v && typeof (v as { url: unknown }).url === "string") {
        const url = String((v as { url: string }).url).trim();
        return /^https?:\/\//i.test(url) ? url : null;
      }
    } catch {
      /* settings table / key optional */
    }
    return null;
  }

  private async requireRestaurantFamilyOrg(organizationId: string) {
    const [org] = await this.db
      .select(this.orgPublicFields)
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    if (!org) throw new NotFoundException("Business not found");
    if (!isRestaurantFamilySystemType(org.systemType)) {
      throw new BadRequestException("Customer menu QR is only for restaurant / ice cream businesses");
    }
    return org;
  }

  private async resolveOrgByMenuToken(token: string) {
    // Prefer org id (always works). Slug lookup only when the column exists.
    const uuidLike =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(token);
    if (uuidLike) {
      const [byId] = await this.db
        .select(this.orgPublicFields)
        .from(organizations)
        .where(eq(organizations.id, token))
        .limit(1);
      if (byId) return byId;
    }

    try {
      const [bySlug] = await this.db
        .select(this.orgPublicFields)
        .from(organizations)
        .where(eq(organizations.publicMenuSlug, token))
        .limit(1);
      if (bySlug) return bySlug;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/public_menu_slug|does not exist/i.test(msg)) throw err;
    }

    return null;
  }

  /** Returns stable unique token; uses public_menu_slug when available, else org id. */
  private async ensurePublicMenuSlug(organizationId: string): Promise<string> {
    try {
      const [existing] = await this.db
        .select({ publicMenuSlug: organizations.publicMenuSlug })
        .from(organizations)
        .where(eq(organizations.id, organizationId))
        .limit(1);
      if (existing?.publicMenuSlug?.trim()) return existing.publicMenuSlug.trim();

      for (let attempt = 0; attempt < 8; attempt++) {
        const slug = newPublicMenuSlug();
        try {
          const [assigned] = await this.db
            .update(organizations)
            .set({ publicMenuSlug: slug, updatedAt: new Date() })
            .where(and(eq(organizations.id, organizationId), isNull(organizations.publicMenuSlug)))
            .returning({ publicMenuSlug: organizations.publicMenuSlug });
          if (assigned?.publicMenuSlug) return assigned.publicMenuSlug;
        } catch {
          // unique collision — retry
        }
        const [fresh] = await this.db
          .select({ publicMenuSlug: organizations.publicMenuSlug })
          .from(organizations)
          .where(eq(organizations.id, organizationId))
          .limit(1);
        if (fresh?.publicMenuSlug?.trim()) return fresh.publicMenuSlug.trim();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!/public_menu_slug|does not exist/i.test(msg)) throw err;
      // Column not migrated yet — unique org id is a valid public token.
      return organizationId;
    }

    return organizationId;
  }

  private async resolvePublicMenuBranch(organizationId: string, preferredBranchCode?: string) {
    const preferred = preferredBranchCode?.trim();
    if (preferred) {
      try {
        return await this.resolveBranch(organizationId, preferred);
      } catch {
        // fall through to first branch
      }
    }
    const [branch] = await this.db
      .select()
      .from(popsBranches)
      .where(eq(popsBranches.organizationId, organizationId))
      .orderBy(asc(popsBranches.createdAt), asc(popsBranches.code))
      .limit(1);
    if (!branch) throw new NotFoundException("No branch found for this restaurant");
    return branch;
  }

  async getBranchMenuAdmin(organizationId: string, branchCode: string) {
    const branch = await this.resolveBranch(organizationId, branchCode);
    const systemType = await this.organizationSystemType(organizationId);
    if (systemType === "ice_cream") {
      await this.seedIceCreamMenuIfMissing(branch);
    } else {
      await this.seedBranchMenuIfEmpty(branch);
    }

    const categories = await this.db
      .select()
      .from(popsMenuCategories)
      .where(eq(popsMenuCategories.branchId, branch.id))
      .orderBy(asc(popsMenuCategories.sortOrder), asc(popsMenuCategories.name));

    const items = await this.db
      .select()
      .from(popsMenuItems)
      .where(eq(popsMenuItems.branchId, branch.id))
      .orderBy(asc(popsMenuItems.sortOrder), asc(popsMenuItems.name));

    return this.buildBranchMenu(branch.code, categories, items);
  }

  async createCategory(organizationId: string, input: CreateMenuCategory) {
    const branch = await this.resolveBranch(organizationId, input.branchCode);
    const [row] = await this.db
      .insert(popsMenuCategories)
      .values({
        organizationId,
        branchId: branch.id,
        name: input.name.trim(),
        imageUrl: input.imageUrl?.trim() || null,
        sortOrder: input.sortOrder ?? 0,
      })
      .returning();
    if (!row) throw new BadRequestException("Failed to create category");
    return {
      id: row.id,
      name: row.name,
      imageUrl: row.imageUrl ?? null,
      sortOrder: row.sortOrder,
      isActive: row.isActive,
    };
  }

  async updateCategory(organizationId: string, categoryId: string, input: UpdateMenuCategory) {
    await this.getCategory(organizationId, categoryId);
    const [row] = await this.db
      .update(popsMenuCategories)
      .set({
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      })
      .where(eq(popsMenuCategories.id, categoryId))
      .returning();
    if (!row) throw new NotFoundException("Category not found");
    return {
      id: row.id,
      name: row.name,
      imageUrl: row.imageUrl ?? null,
      sortOrder: row.sortOrder,
      isActive: row.isActive,
    };
  }

  async deleteCategory(organizationId: string, categoryId: string) {
    await this.getCategory(organizationId, categoryId);
    await this.db.delete(popsMenuCategories).where(eq(popsMenuCategories.id, categoryId));
    return { ok: true };
  }

  async createItem(organizationId: string, input: CreateMenuItem) {
    const branch = await this.resolveBranch(organizationId, input.branchCode);
    await this.getCategory(organizationId, input.categoryId, branch.id);

    const variants = input.variants ?? [];
    const basePrice =
      variants.length > 0
        ? Math.min(...variants.map((v) => v.price))
        : (input.price ?? null);
    if (basePrice == null) {
      throw new BadRequestException("Provide a price or at least one sub-category");
    }

    const [row] = await this.db
      .insert(popsMenuItems)
      .values({
        organizationId,
        branchId: branch.id,
        categoryId: input.categoryId,
        name: input.name.trim(),
        secondaryName: input.secondaryName?.trim() || null,
        imageUrl: input.imageUrl?.trim() || null,
        portion: variants.length > 0 ? null : (input.portion ?? null),
        pricePkr: basePrice,
        barcode: variants.length > 0 ? null : (input.barcode?.trim() || null),
        happyHour: variants.length > 0 ? false : (input.happyHour ?? false),
        featured: input.featured ?? false,
        sortOrder: input.sortOrder ?? 0,
        discountable: input.discountable ?? true,
        nonDiscountable: input.nonDiscountable ?? false,
        nonTaxable: input.nonTaxable ?? false,
        askForPrice: input.askForPrice ?? false,
        askForQty: input.askForQty ?? false,
        allowManualDiscount: input.allowManualDiscount ?? false,
        defaultDiscountPct: input.defaultDiscountPct ?? 0,
        simplePrice: input.simplePrice ?? false,
      })
      .returning();

    if (!row) throw new BadRequestException("Failed to create menu item");
    if (variants.length > 0) {
      await this.insertVariants(row.id, variants);
    }
    return this.mapItemWithVariants(row, await this.loadVariantsForItem(row.id));
  }

  async updateItem(organizationId: string, itemId: string, input: UpdateMenuItem) {
    const existing = await this.getItem(organizationId, itemId);
    if (input.categoryId) {
      await this.getCategory(organizationId, input.categoryId, existing.branchId);
    }

    const variants = input.variants;
    const nextPrice =
      variants && variants.length > 0
        ? Math.min(...variants.map((v) => v.price))
        : input.price;

    const [row] = await this.db
      .update(popsMenuItems)
      .set({
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.secondaryName !== undefined
          ? { secondaryName: input.secondaryName?.trim() || null }
          : {}),
        ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
        ...(variants && variants.length > 0
          ? { portion: null, barcode: null, happyHour: false }
          : {
              ...(input.portion !== undefined ? { portion: input.portion } : {}),
              ...(input.barcode !== undefined ? { barcode: input.barcode } : {}),
              ...(input.happyHour !== undefined ? { happyHour: input.happyHour } : {}),
            }),
        ...(input.featured !== undefined ? { featured: input.featured } : {}),
        ...(nextPrice !== undefined ? { pricePkr: nextPrice } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
        ...(input.discountable !== undefined ? { discountable: input.discountable } : {}),
        ...(input.nonDiscountable !== undefined ? { nonDiscountable: input.nonDiscountable } : {}),
        ...(input.nonTaxable !== undefined ? { nonTaxable: input.nonTaxable } : {}),
        ...(input.askForPrice !== undefined ? { askForPrice: input.askForPrice } : {}),
        ...(input.askForQty !== undefined ? { askForQty: input.askForQty } : {}),
        ...(input.allowManualDiscount !== undefined
          ? { allowManualDiscount: input.allowManualDiscount }
          : {}),
        ...(input.defaultDiscountPct !== undefined
          ? { defaultDiscountPct: input.defaultDiscountPct }
          : {}),
        ...(input.simplePrice !== undefined ? { simplePrice: input.simplePrice } : {}),
      })
      .where(eq(popsMenuItems.id, itemId))
      .returning();

    if (!row) throw new NotFoundException("Menu item not found");

    if (variants) {
      await this.db.delete(popsMenuItemVariants).where(eq(popsMenuItemVariants.menuItemId, itemId));
      if (variants.length > 0) {
        await this.insertVariants(itemId, variants);
      }
    }

    return this.mapItemWithVariants(row, await this.loadVariantsForItem(itemId));
  }

  async deleteItem(organizationId: string, itemId: string) {
    await this.getItem(organizationId, itemId);
    await this.db.delete(popsMenuItems).where(eq(popsMenuItems.id, itemId));
    return { ok: true };
  }

  private async buildBranchMenu(
    branchCode: string,
    categories: (typeof popsMenuCategories.$inferSelect)[],
    items: (typeof popsMenuItems.$inferSelect)[],
  ) {
    const variantMap = await this.loadVariantsForItems(items.map((i) => i.id));
    return {
      branchCode,
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        imageUrl: c.imageUrl ?? null,
        sortOrder: c.sortOrder,
        isActive: c.isActive,
      })),
      items: items.map((i) => this.mapItemWithVariants(i, variantMap.get(i.id) ?? [])),
    };
  }

  private mapItemWithVariants(
    row: typeof popsMenuItems.$inferSelect,
    variants: (typeof popsMenuItemVariants.$inferSelect)[],
  ) {
    const mappedVariants = variants.map((v) => ({
      id: v.id,
      label: v.label,
      price: v.pricePkr,
      barcode: v.barcode,
      happyHour: v.happyHour,
      isActive: v.isActive,
      sortOrder: v.sortOrder,
    }));
    const minVariantPrice =
      mappedVariants.length > 0 ? Math.min(...mappedVariants.map((v) => v.price)) : null;

    return {
      id: row.id,
      categoryId: row.categoryId,
      name: row.name,
      secondaryName: row.secondaryName ?? null,
      imageUrl: row.imageUrl ?? null,
      portion: row.portion as MenuPortion | null,
      price: minVariantPrice ?? row.pricePkr,
      barcode: row.barcode,
      happyHour: row.happyHour,
      featured: row.featured,
      isActive: row.isActive,
      sortOrder: row.sortOrder,
      variants: mappedVariants,
      discountable: row.discountable,
      nonDiscountable: row.nonDiscountable,
      nonTaxable: row.nonTaxable,
      askForPrice: row.askForPrice,
      askForQty: row.askForQty,
      allowManualDiscount: row.allowManualDiscount,
      defaultDiscountPct: row.defaultDiscountPct ?? 0,
      simplePrice: row.simplePrice ?? false,
    };
  }

  private async loadVariantsForItem(itemId: string) {
    const map = await this.loadVariantsForItems([itemId]);
    return map.get(itemId) ?? [];
  }

  private async loadVariantsForItems(itemIds: string[]) {
    const map = new Map<string, (typeof popsMenuItemVariants.$inferSelect)[]>();
    if (itemIds.length === 0) return map;

    const rows = await this.db
      .select()
      .from(popsMenuItemVariants)
      .where(inArray(popsMenuItemVariants.menuItemId, itemIds))
      .orderBy(asc(popsMenuItemVariants.sortOrder), asc(popsMenuItemVariants.label));

    for (const row of rows) {
      const list = map.get(row.menuItemId) ?? [];
      list.push(row);
      map.set(row.menuItemId, list);
    }
    return map;
  }

  private async insertVariants(itemId: string, variants: CreateMenuItemVariant[]) {
    let sort = 0;
    for (const variant of variants) {
      await this.db.insert(popsMenuItemVariants).values({
        menuItemId: itemId,
        label: variant.label.trim(),
        pricePkr: variant.price,
        barcode: variant.barcode?.trim() || null,
        happyHour: variant.happyHour ?? false,
        sortOrder: sort++,
      });
    }
  }

  private async resolveBranch(organizationId: string, branchCode: string) {
    const code = branchCode.trim();
    const rows = await this.db
      .select()
      .from(popsBranches)
      .where(and(eq(popsBranches.organizationId, organizationId), eq(popsBranches.code, code)))
      .limit(1);
    const branch = rows[0];
    if (!branch) throw new NotFoundException(`Branch not found: ${code}`);
    return branch;
  }

  private async getCategory(organizationId: string, categoryId: string, branchId?: string) {
    const rows = await this.db
      .select()
      .from(popsMenuCategories)
      .where(eq(popsMenuCategories.id, categoryId))
      .limit(1);
    const cat = rows[0];
    if (!cat || cat.organizationId !== organizationId) {
      throw new NotFoundException("Category not found");
    }
    if (branchId && cat.branchId !== branchId) throw new NotFoundException("Category not found");
    return cat;
  }

  private async getItem(organizationId: string, itemId: string) {
    const rows = await this.db
      .select()
      .from(popsMenuItems)
      .where(eq(popsMenuItems.id, itemId))
      .limit(1);
    const item = rows[0];
    if (!item || item.organizationId !== organizationId) {
      throw new NotFoundException("Menu item not found");
    }
    return item;
  }
}
