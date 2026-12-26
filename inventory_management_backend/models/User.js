// models/User.js
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const UserSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
    unique: true
  },
  passwordHash: {
    type: String,
    required: true
  },
  email: {
    type: String,
    required: true,
    unique: true
  },
  profileImage: {
    type: String,
    default: ''
  },
  role: {
    type: String,
    enum: ['owner', 'admin', 'staff'],
    default: 'staff'
  },
  showInTeam: {
    type: Boolean,
    default: true
  },
  permissions: {
    inventoryManagement: {
      view: Boolean,
      edit: Boolean,
      delete: Boolean
    },
    priceManagement: {
      view: Boolean,
      edit: Boolean
    },
    settings: {
      view: Boolean,
      edit: Boolean
    },
    suppliers: {
      view: Boolean,
      add: Boolean,
      edit: Boolean,
      delete: Boolean
    },
    purchases: {
      view: Boolean,
      create: Boolean,
      edit: Boolean,
      delete: Boolean
    },
    sales: {
      view: Boolean,
      create: Boolean,
      edit: Boolean,
      delete: Boolean
    },
    userManagement: {
      view: Boolean,
      editSelf: Boolean,
      editOthers: Boolean,
      deleteSelf: Boolean,
      deleteOthers: Boolean,
      // Explicit grant needed for a non-owner to edit or delete other admin accounts.
      manageAdmins: Boolean
    },
    categories: {
      view: Boolean,
      add: Boolean,
      edit: Boolean,
      delete: Boolean
    },
    products: {
      view: Boolean,
      add: Boolean,
      edit: Boolean,
      delete: Boolean
    },
    shops: {
      view: Boolean,
      add: Boolean,
      edit: Boolean,
      delete: Boolean
    },
    transfers: {
      view: Boolean,
      create: Boolean,
      edit: Boolean,
      delete: Boolean
    },
    reports: {
      view: Boolean,
      generate: Boolean,
      export: Boolean
    }
  },
  lastLogin: Date,
  // Live-demo account (config/demo.js). Set only by scripts/demo-reset.js, never through the
  // API. Demo users are accepted only by a DEMO_MODE deployment, and other users never are.
  isDemo: {
    type: Boolean,
    default: false
  },
  createdAt: {
    type: Date,
    default: Date.now
  }
});

// Password hashing middleware
// Plain-text passwords are never stored. Setting `user.password = '...'` hashes the value
// into passwordHash on save; passwordHash itself is never re-hashed.
UserSchema.virtual('password').set(function(value) {
  this._plainPassword = value;
});

UserSchema.pre('save', async function() {
  if (this._plainPassword === undefined) return;
  if (typeof this._plainPassword !== 'string' || this._plainPassword.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }
  this.passwordHash = await bcrypt.hash(this._plainPassword, 10);
  this._plainPassword = undefined;
});

module.exports = mongoose.model('User', UserSchema);