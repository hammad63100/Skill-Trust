import { Schema, model } from "mongoose";
import {
  IsEmail,
  IsIn,
  IsString,
  Length,
  Matches,
  MaxLength,
} from "class-validator";

const accountTypes = ["student", "institution", "employer"] as const;
const storedAccountTypes = [...accountTypes, "platform_admin"] as const;
type AccountType = (typeof accountTypes)[number];

export const Account = model(
  "Account",
  new Schema(
    {
      name: { type: String, required: true },
      email: { type: String, required: true, unique: true },
      passwordHash: { type: String, required: true },
      accountType: { type: String, enum: storedAccountTypes, required: true },
      emailVerified: { type: Boolean, default: false },
      suspended: { type: Boolean, default: false },
      verificationHash: { type: String, index: true },
      verificationExpires: Date,
    },
    { timestamps: true },
  ),
);

export class LoginInput {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @Length(1, 128)
  password!: string;
}

export class RegistrationInput extends LoginInput {
  @IsString()
  @Matches(/\S/)
  @MaxLength(100)
  name!: string;

  @Length(12, 128)
  declare password: string;

  @IsIn(accountTypes)
  accountType!: AccountType;
}

export class VerificationInput {
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  token!: string;
}
