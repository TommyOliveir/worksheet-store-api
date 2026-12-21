import { Body, Controller, Get, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { MySchool, SchoolPlanOffer, SchoolsService } from './schools.service';
import { CreateSchoolDto } from './dto/create-school.dto';
import { Public } from '../../common/decorators/public.decorator';
import { GetUser } from '../../common/decorators/get-user.decorator';
import { CREDENTIALS_THROTTLE } from '../auth/auth-throttle.constants';

@Controller('schools')
export class SchoolsController {
  constructor(private readonly schoolsService: SchoolsService) {}

  // Shown on the public "For schools" page.
  @Public()
  @Get('plans')
  listPlans(): SchoolPlanOffer[] {
    return this.schoolsService.listPlans();
  }

  // Creates a school row each time, so it gets the sign-up rate limit.
  @Throttle(CREDENTIALS_THROTTLE)
  @Post()
  create(
    @GetUser('id') userId: string,
    @Body() dto: CreateSchoolDto,
  ): Promise<MySchool> {
    return this.schoolsService.create(userId, dto);
  }

  @Get('mine')
  findMine(@GetUser('id') userId: string): Promise<MySchool> {
    return this.schoolsService.findMine(userId);
  }
}
