import { Body, Controller, Delete, Get, Param, Patch, Post, Query, UploadedFile, UseGuards, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  createMenuCategorySchema,
  createMenuItemSchema,
  setPublicMenuEnabledSchema,
  setPublicMenuShowBrandingSchema,
  updateMenuCategorySchema,
  updateMenuItemSchema,
} from "@platform/contracts";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AccessJwtPayload } from "../auth/jwt.types";
import { PermissionsGuard } from "../users/permissions.guard";
import { RequirePermissions } from "../users/require-permission.decorator";
import { SystemTypeGuard } from "../users/system-type.guard";
import { RequireSystemType } from "../users/require-system-type.decorator";
import { MenuScanService } from "./menu-scan.service";
import { MenuService } from "./menu.service";
import { MenuUploadService } from "./menu-upload.service";
import type { MenuUploadedFile } from "./menu-upload.types";

@Controller("v1/menu")
@UseGuards(JwtAuthGuard, PermissionsGuard, SystemTypeGuard)
@RequireSystemType("restaurant", "ice_cream")
export class MenuController {
  constructor(
    private readonly menu: MenuService,
    private readonly uploads: MenuUploadService,
    private readonly scan: MenuScanService,
  ) {}

  @Get()
  @RequirePermissions("pops.read")
  getMenu(@CurrentUser() user: AccessJwtPayload, @Query("branchCode") branchCode: string) {
    return this.menu.getBranchMenu(user.organizationId, branchCode?.trim() ?? "");
  }

  @Get("admin")
  @RequirePermissions("pops.menu.manage")
  getMenuAdmin(@CurrentUser() user: AccessJwtPayload, @Query("branchCode") branchCode: string) {
    return this.menu.getBranchMenuAdmin(user.organizationId, branchCode?.trim() ?? "");
  }

  /** Unique restaurant menu QR (same for all tables; customers view menu only). */
  @Get("public-qr")
  @RequirePermissions("pops.read")
  getPublicMenuQr(
    @CurrentUser() user: AccessJwtPayload,
    @Query("branchCode") branchCode?: string,
  ) {
    return this.menu.ensureRestaurantMenuQr(user.organizationId, branchCode?.trim());
  }

  /** House + per-table customer links with active toggles. */
  @Get("customer-links")
  @RequirePermissions("pops.menu.manage")
  listCustomerLinks(
    @CurrentUser() user: AccessJwtPayload,
    @Query("branchCode") branchCode: string,
  ) {
    return this.menu.listCustomerMenuLinks(user.organizationId, branchCode?.trim() ?? "");
  }

  @Patch("public-qr/enabled")
  @RequirePermissions("pops.menu.manage")
  setPublicMenuEnabled(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    const parsed = setPublicMenuEnabledSchema.parse(body);
    return this.menu.setPublicMenuEnabled(user.organizationId, parsed.enabled);
  }

  @Patch("public-qr/show-branding")
  @RequirePermissions("pops.menu.manage")
  setPublicMenuShowBranding(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    const parsed = setPublicMenuShowBrandingSchema.parse(body);
    return this.menu.setPublicMenuShowBranding(user.organizationId, parsed.showBranding);
  }

  @Post("categories")
  @RequirePermissions("pops.menu.manage")
  createCategory(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.menu.createCategory(user.organizationId, createMenuCategorySchema.parse(body));
  }

  @Patch("categories/:categoryId")
  @RequirePermissions("pops.menu.manage")
  updateCategory(
    @CurrentUser() user: AccessJwtPayload,
    @Param("categoryId") categoryId: string,
    @Body() body: unknown,
  ) {
    return this.menu.updateCategory(
      user.organizationId,
      categoryId,
      updateMenuCategorySchema.parse(body),
    );
  }

  @Delete("categories/:categoryId")
  @RequirePermissions("pops.menu.manage")
  deleteCategory(@CurrentUser() user: AccessJwtPayload, @Param("categoryId") categoryId: string) {
    return this.menu.deleteCategory(user.organizationId, categoryId);
  }

  @Post("items")
  @RequirePermissions("pops.menu.manage")
  createItem(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    return this.menu.createItem(user.organizationId, createMenuItemSchema.parse(body));
  }

  @Patch("items/:itemId")
  @RequirePermissions("pops.menu.manage")
  updateItem(
    @CurrentUser() user: AccessJwtPayload,
    @Param("itemId") itemId: string,
    @Body() body: unknown,
  ) {
    return this.menu.updateItem(user.organizationId, itemId, updateMenuItemSchema.parse(body));
  }

  @Delete("items/:itemId")
  @RequirePermissions("pops.menu.manage")
  deleteItem(@CurrentUser() user: AccessJwtPayload, @Param("itemId") itemId: string) {
    return this.menu.deleteItem(user.organizationId, itemId);
  }

  @Post("upload-image")
  @RequirePermissions("pops.menu.manage")
  @UseInterceptors(
    FileInterceptor("image", {
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  uploadImage(@CurrentUser() user: AccessJwtPayload, @UploadedFile() file: MenuUploadedFile) {
    return this.uploads.saveMenuImage(user.organizationId, file).then((imageUrl) => ({ imageUrl }));
  }

  /** Photograph a paper menu → OCR/extract dishes with LLM vision. */
  @Post("scan-image")
  @RequirePermissions("pops.menu.manage", "pops.menu.create")
  @UseInterceptors(
    FileInterceptor("image", {
      limits: { fileSize: 8 * 1024 * 1024 },
    }),
  )
  scanImage(@CurrentUser() user: AccessJwtPayload, @UploadedFile() file: MenuUploadedFile) {
    return this.scan.scanMenuImage(user.organizationId, file);
  }

  /** Suggest recipe ingredient lines for one dish (after scan create). */
  @Post("scan-ingredients")
  @RequirePermissions("pops.menu.manage", "pops.menu.create", "pops.inventory.manage")
  suggestIngredients(@Body() body: unknown) {
    const name =
      body && typeof body === "object" && "itemName" in body
        ? String((body as { itemName?: unknown }).itemName ?? "").trim()
        : "";
    return this.scan.suggestIngredients(name);
  }
}
