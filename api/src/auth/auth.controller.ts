import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import {
  acceptInviteSchema,
  loginRequestSchema,
  mfaConfirmRequestSchema,
  mfaDisableRequestSchema,
  mfaLoginRequestSchema,
  pinLoginRequestSchema,
  refreshRequestSchema,
} from "@platform/contracts";
import { AuthService } from "./auth.service";
import { UsersService } from "../users/users.service";
import { JwtAuthGuard } from "./jwt-auth.guard";
import { CurrentUser } from "./current-user.decorator";
import type { AccessJwtPayload } from "./jwt.types";

@Controller("v1/auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
  ) {}

  @Post("login")
  async login(@Body() body: unknown) {
    const parsed = loginRequestSchema.safeParse(body);
    if (!parsed.success) {
      const emailIssue = parsed.error.issues.find((i) => i.path[0] === "email");
      const passwordIssue = parsed.error.issues.find((i) => i.path[0] === "password");
      if (emailIssue) throw new BadRequestException("Enter a valid email address.");
      if (passwordIssue) {
        throw new BadRequestException(
          passwordIssue.code === "too_small"
            ? "Password must be at least 8 characters."
            : "Enter a valid password.",
        );
      }
      throw new BadRequestException("Invalid email or password format");
    }
    return this.auth.login(parsed.data.email, parsed.data.password);
  }

  @Post("login/mfa")
  async loginMfa(@Body() body: unknown) {
    const parsed = mfaLoginRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid authenticator session or code");
    }
    return this.auth.completeMfaLogin(parsed.data.mfaToken, parsed.data.code);
  }

  @Get("mfa/status")
  @UseGuards(JwtAuthGuard)
  mfaStatus(@CurrentUser() user: AccessJwtPayload) {
    return this.auth.getMfaStatus(user);
  }

  @Post("mfa/setup")
  @UseGuards(JwtAuthGuard)
  mfaSetup(@CurrentUser() user: AccessJwtPayload) {
    return this.auth.setupMfa(user);
  }

  @Post("mfa/confirm")
  @UseGuards(JwtAuthGuard)
  mfaConfirm(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    const parsed = mfaConfirmRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Enter the 6-digit authenticator code");
    }
    return this.auth.confirmMfa(user, parsed.data.code);
  }

  @Post("mfa/disable")
  @UseGuards(JwtAuthGuard)
  mfaDisable(@CurrentUser() user: AccessJwtPayload, @Body() body: unknown) {
    const parsed = mfaDisableRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Password and 6-digit authenticator code are required");
    }
    return this.auth.disableMfa(user, parsed.data.code, parsed.data.password);
  }

  @Post("pin-login")
  async pinLogin(@Body() body: unknown) {
    const parsed = pinLoginRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid branch code or PIN format");
    }
    return this.auth.pinLogin(parsed.data.branchCode, parsed.data.pin);
  }

  @Post("refresh")
  async refresh(@Body() body: unknown) {
    const parsed = refreshRequestSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("Invalid refresh token");
    }
    return this.auth.refresh(parsed.data.refreshToken);
  }

  @Get("invite")
  previewInvite(@Query("token") token: string | undefined) {
    if (!token?.trim()) throw new BadRequestException("Missing invite token");
    return this.users.getInvitePreview(token.trim());
  }

  @Post("accept-invite")
  async acceptInvite(@Body() body: unknown) {
    const parsed = acceptInviteSchema.parse(body);
    const { email } = await this.users.acceptInvite(parsed);
    return this.auth.login(email, parsed.password);
  }
}
