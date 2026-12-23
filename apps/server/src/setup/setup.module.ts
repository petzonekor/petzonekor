import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Injectable,
  Module,
  Post,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma.service';
import { Public } from '../common/auth';
import { fiscalYear } from '../common/gst';

const INDIAN_STATES = [
  'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar', 'Chhattisgarh', 'Goa', 'Gujarat',
  'Haryana', 'Himachal Pradesh', 'Jharkhand', 'Karnataka', 'Kerala', 'Madhya Pradesh',
  'Maharashtra', 'Manipur', 'Meghalaya', 'Mizoram', 'Nagaland', 'Odisha', 'Punjab',
  'Rajasthan', 'Sikkim', 'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh',
  'Uttarakhand', 'West Bengal', 'Andaman and Nicobar Islands', 'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Jammu and Kashmir', 'Ladakh',
  'Lakshadweep', 'Puducherry',
];

const DEFAULT_SERVICES = [
  { name: 'Basic Bath', price: 699, durationMin: 45 },
  { name: 'Full Grooming', price: 1499, durationMin: 90 },
  { name: 'Haircut & Styling', price: 899, durationMin: 60 },
  { name: 'Nail Clipping', price: 299, durationMin: 15 },
  { name: 'Ear Cleaning', price: 249, durationMin: 15 },
  { name: 'Tick & Flea Treatment', price: 599, durationMin: 45 },
  { name: 'Medicated Spa', price: 1999, durationMin: 75 },
];

const DEFAULT_TEMPLATES = [
  { key: 'vaccination_due', name: 'Vaccination due', body: 'Hi {OwnerName}, {PetName}\'s vaccination is due on {DueDate}. Please book a visit at {ShopName}, {BranchName}. — {ShopName}' },
  { key: 'deworming_due', name: 'Deworming due', body: 'Hi {OwnerName}, it is time for {PetName}\'s deworming (due {DueDate}). Call {ShopName} to schedule.' },
  { key: 'grooming_due', name: 'Grooming reminder', body: 'Hi {OwnerName}, {PetName} is due for grooming on {DueDate}. Book at {ShopName}, {BranchName}.' },
  { key: 'boarding_due', name: 'Boarding reminder', body: 'Hi {OwnerName}, your boarding booking for {PetName} starts on {DueDate}. Please carry vaccination records.' },
  { key: 'vet_followup', name: 'Vet follow-up', body: 'Hi {OwnerName}, {PetName} has a follow-up visit due on {DueDate} at {ShopName}.' },
  { key: 'food_reorder', name: 'Food reorder', body: 'Hi {OwnerName}, {PetName}\'s food is likely to run out around {DueDate}. Reorder from {ShopName} and we will deliver it.' },
  { key: 'payment_due', name: 'Payment follow-up', body: 'Hi {OwnerName}, a balance of {Balance} is pending for {PetName}\'s account. Pay via UPI: {UPILink} — {ShopName}' },
  { key: 'birthday', name: 'Pet birthday', body: 'Happy birthday to {PetName}! 🎂 Visit {ShopName} this month for a special birthday treat.' },
  { key: 'membership_expiry', name: 'Membership expiry', body: 'Hi {OwnerName}, your {ShopName} membership expires on {DueDate}. Renew to keep your benefits.' },
];

@Injectable()
export class SetupService {
  constructor(private prisma: PrismaService) {}

  async status() {
    const [count, org] = await Promise.all([
      this.prisma.organization.count(),
      this.prisma.organization.findFirst({ orderBy: { createdAt: 'asc' } }),
    ]);
    return {
      initialized: count > 0,
      businessName: org?.name || null,
      states: INDIAN_STATES,
      version: '1.0.0',
    };
  }

  async create(body: any) {
    const existingOrgs = await this.prisma.organization.count();
    if (existingOrgs > 0) {
      throw new BadRequestException('This workspace is already set up. Sign in with the owner account.');
    }
    if (!body?.organizationName?.trim()) throw new BadRequestException('Business name is required');
    if (!body?.ownerName?.trim()) throw new BadRequestException('Owner name is required');
    if (!body?.email?.includes('@')) throw new BadRequestException('A valid email is required');
    if (!body?.password || body.password.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters');
    }
    if (body.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(body.gstin)) {
      throw new BadRequestException('GSTIN format looks invalid. Expected 15 characters, e.g. 29ABCDE1234F1Z5.');
    }
    const existing = await this.prisma.user.findUnique({
      where: { email: body.email.trim().toLowerCase() },
    });
    if (existing) throw new BadRequestException('An account with this email already exists');

    const fy = body.fiscalYear || fiscalYear();
    return this.prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: body.organizationName.trim(),
          legalName: body.legalName || body.organizationName.trim(),
          phone: body.phone || null,
          email: body.email.trim().toLowerCase(),
          address: body.address || null,
          city: body.city || null,
          state: body.state || null,
          pincode: body.pincode || null,
          gstin: body.gstin || null,
          gstInclusive: !!body.gstInclusive,
          fiscalYear: fy,
          setupComplete: true,
        },
      });
      const branch = await tx.branch.create({
        data: {
          organizationId: org.id,
          name: body.branchName || 'Main Branch',
          code: body.branchCode || 'MAIN',
          address: body.address || null,
          city: body.city || null,
          state: body.state || null,
          pincode: body.pincode || null,
          gstin: body.gstin || null,
          phone: body.phone || null,
          upiId: body.upiId || null,
          invoicePrefix: (body.invoicePrefix || 'PZ').toUpperCase(),
          isHeadOffice: true,
        },
      });
      const owner = await tx.user.create({
        data: {
          organizationId: org.id,
          branchId: branch.id,
          name: body.ownerName.trim(),
          email: body.email.trim().toLowerCase(),
          phone: body.phone || null,
          passwordHash: await bcrypt.hash(body.password, 10),
          role: 'ORG_OWNER',
        },
      });
      await tx.groomingService.createMany({
        data: DEFAULT_SERVICES.map((s) => ({
          organizationId: org.id,
          name: s.name,
          price: s.price,
          durationMin: s.durationMin,
          gstRate: 18,
          sac: '9997',
        })),
      });
      await tx.reminderTemplate.createMany({
        data: DEFAULT_TEMPLATES.map((t) => ({ organizationId: org.id, ...t })),
      });
      await tx.documentSequence.create({
        data: {
          organizationId: org.id,
          branchId: branch.id,
          docType: 'tax_invoice',
          fy,
          prefix: (body.invoicePrefix || 'PZ').toUpperCase(),
          nextNumber: 1,
        },
      });
      return { organizationId: org.id, branchId: branch.id, userId: owner.id };
    });
  }
}

@Controller('setup')
export class SetupController {
  constructor(private setup: SetupService) {}

  @Public()
  @Get('status')
  status() {
    return this.setup.status();
  }

  @Public()
  @Post()
  create(@Body() body: any) {
    return this.setup.create(body);
  }
}

@Module({
  controllers: [SetupController],
  providers: [SetupService],
})
export class SetupModule {}

