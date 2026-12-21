import { Module } from '@nestjs/common';
import { SchoolsController } from './schools.controller';
import { SchoolsService } from './schools.service';

@Module({
  controllers: [SchoolsController],
  providers: [SchoolsService],
  // For AuthService: signing up as a school creates the account and the
  // school in one transaction.
  exports: [SchoolsService],
})
export class SchoolsModule {}
