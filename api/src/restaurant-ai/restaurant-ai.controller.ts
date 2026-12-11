import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  restaurantAiChatRequestSchema,
  restaurantAiCreateConversationSchema,
} from "@platform/contracts";
import { JwtAuthGuard } from "../auth/jwt-auth.guard";
import { CurrentUser } from "../auth/current-user.decorator";
import type { AccessJwtPayload } from "../auth/jwt.types";
import { PermissionsGuard } from "../users/permissions.guard";
import { RequirePermissions } from "../users/require-permission.decorator";
import { SystemTypeGuard } from "../users/system-type.guard";
import { RequireSystemType } from "../users/require-system-type.decorator";
import { RestaurantAiService } from "./restaurant-ai.service";

@Controller("v1/restaurant-ai")
@UseGuards(JwtAuthGuard, PermissionsGuard, SystemTypeGuard)
@RequireSystemType("restaurant", "ice_cream")
export class RestaurantAiController {
  constructor(private readonly restaurantAi: RestaurantAiService) {}

  @Get("status")
  @RequirePermissions("pops.ai.assistant", "pops.users.manage", "*")
  status(@CurrentUser() user: AccessJwtPayload) {
    return this.restaurantAi.getStatus(user);
  }

  @Get("insights")
  @RequirePermissions("pops.ai.assistant", "pops.users.manage", "*")
  insights(
    @CurrentUser() user: AccessJwtPayload,
    @Query("branchCode") branchCode: string,
    @Query("from") from?: string,
    @Query("to") to?: string,
  ) {
    return this.restaurantAi.getInsights(user, branchCode, { from, to });
  }

  @Get("conversations")
  @RequirePermissions("pops.ai.assistant", "pops.users.manage", "*")
  listConversations(@CurrentUser() user: AccessJwtPayload) {
    return this.restaurantAi.listConversations(user);
  }

  @Get("conversations/:id")
  @RequirePermissions("pops.ai.assistant", "pops.users.manage", "*")
  getConversation(@CurrentUser() user: AccessJwtPayload, @Param("id") id: string) {
    return this.restaurantAi.getConversation(user, id);
  }

  @Post("conversations")
  @RequirePermissions("pops.ai.assistant", "pops.users.manage", "*")
  createConversation(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    const parsed = restaurantAiCreateConversationSchema.parse(body);
    return this.restaurantAi.createConversation(user, parsed);
  }

  @Delete("conversations/:id")
  @RequirePermissions("pops.ai.assistant", "pops.users.manage", "*")
  deleteConversation(@CurrentUser() user: AccessJwtPayload, @Param("id") id: string) {
    return this.restaurantAi.deleteConversation(user, id);
  }

  @Post("chat")
  @RequirePermissions("pops.ai.assistant", "pops.users.manage", "*")
  chat(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    const parsed = restaurantAiChatRequestSchema.parse(body);
    return this.restaurantAi.chat(user, parsed);
  }
}
