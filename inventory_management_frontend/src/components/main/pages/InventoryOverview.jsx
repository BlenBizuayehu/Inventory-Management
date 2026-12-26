import { useEffect, useState } from 'react';
import {
  FaHistory,
  FaShopify,
  FaShoppingCart,
  FaWarehouse
} from 'react-icons/fa';
import { Link } from 'react-router-dom';
import api from '../../../api';
import { useShop } from '../../../context/shopContext';
import DashboardHome from './DashboardHome';
import './InventoryOverview.css';

const InventoryOverview = () => {
  const [activeTab, setActiveTab] = useState('overview');
  const [storeInventory, setStoreInventory] = useState([]);
  const [shopInventory, setShopInventory] = useState([]);
  const [isLoading, setIsLoading] = useState({
    stores: true,
    shops: true,
    inventory: false,
    stats: false
  });
  
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [selectedStore, setSelectedStore] = useState('');
  const [selectedShop, setSelectedShop] = useState('');
  const [stores, setStores] = useState([]);
  const [shops, setShops] = useState([]);
  
  // Use shop context
  const { currentShop, userShops, userRole, loading: shopContextLoading, hasFullAccess } = useShop();
  

  // DEBUG: Log context information
  
  // Get accessible shops for current user
  const getAccessibleShops = () => {
    if (hasFullAccess) {
      console.log('Owner/admin: Returning all shops', shops.length);
      return shops; // Owners/admins see all shops
    }
    // Regular users only see their assigned shops
    const accessibleShops = shops.filter(shop =>
      userShops.some(userShop => userShop.shopId === shop._id)
    );
    console.log('Regular user: Returning accessible shops', accessibleShops.length);
    return accessibleShops;
  };

  // Check if user can access a specific shop
  const canAccessShop = (shopId) => {
    if (hasFullAccess) {
      console.log('Owner/admin can access shop:', shopId);
      return true;
    }
    const canAccess = userShops.some(userShop => userShop.shopId === shopId);
    console.log('Regular user can access shop', shopId, ':', canAccess);
    return canAccess;
  };

  // Check if user can view store inventory (OWNER/ADMIN ONLY)
  const canViewStoreInventory = () => {
    // Only owners and admins can view store inventory
    const canView = userRole === 'owner' || userRole === 'admin';
    console.log('Can view store inventory:', canView, 'User role:', userRole);
    return canView;
  };


  // Fetch store inventory with access control - OWNER/ADMIN ONLY
  const fetchStoreInventory = async (storeId) => {
    if (!storeId || !canViewStoreInventory()) {
      setStoreInventory([]);
      return;
    }

    setIsLoading(prev => ({ ...prev, inventory: true }));

    try {
      const inventoryRes = await api.get(`/inventory/store/${storeId}`);
      console.log('Store inventory response:', inventoryRes.data);

      const inventoryData = inventoryRes.data.data || inventoryRes.data || [];

      const processedInventory = inventoryData.map(item => {
        const totalPieces = item.batchBreakdown?.reduce((sum, batch) => {
          return sum + ((batch.packs || 0) * (batch.packSize || 1)) + (batch.pieces || 0);
        }, 0) || 0;

        return {
          ...item,
          totalQuantity: totalPieces,
          product: item.product || { name: 'Unknown Product', sku: 'N/A' },
          batchBreakdown: item.batchBreakdown || []
        };
      });

      setStoreInventory(processedInventory);

    } catch (error) {
      console.error('Error fetching store inventory:', error);
      if (error.response?.status === 403) {
        // User doesn't have access to this store
        setStoreInventory([]);
      } else {
        setStoreInventory([]);
      }
    } finally {
      setIsLoading(prev => ({ ...prev, inventory: false }));
    }
  };

  // Fetch shop inventory with access control
  const fetchShopInventory = async (shopId) => {
    if (!shopId || !canAccessShop(shopId)) {
      setShopInventory([]);
      return;
    }

    setIsLoading(prev => ({ ...prev, inventory: true }));

    try {
      const inventoryRes = await api.get(`/inventory/shop/${shopId}`);
      console.log('Shop inventory response:', inventoryRes.data);

      const inventoryData = inventoryRes.data.data || inventoryRes.data || [];

      const processedInventory = inventoryData.map(item => {
        const totalPieces = item.batchBreakdown?.reduce((sum, batch) => {
          return sum + ((batch.packs || 0) * (batch.packSize || 1)) + (batch.pieces || 0);
        }, 0) || 0;

        return {
          ...item,
          totalQuantity: totalPieces,
          product: item.product || { name: 'Unknown Product', sku: 'N/A' },
          batchBreakdown: item.batchBreakdown || []
        };
      });

      setShopInventory(processedInventory);

    } catch (error) {
      console.error('Error fetching shop inventory:', error);
      if (error.response?.status === 403) {
        // User doesn't have access to this shop
        setShopInventory([]);
      } else {
        setShopInventory([]);
      }
    } finally {
      setIsLoading(prev => ({ ...prev, inventory: false }));
    }
  };

  // Stores and shops for the inventory tabs, with default selections the user may access.
  useEffect(() => {
    if (shopContextLoading) return;
    let live = true;
    const fetchLocations = async () => {
      try {
        const [storesResponse, shopsResponse] = await Promise.all([api.get('/stores'), api.get('/shops')]);
        if (!live) return;
        const storesData = storesResponse.data.data || storesResponse.data || [];
        const shopsData = shopsResponse.data.data || shopsResponse.data || [];
        setStores(storesData);
        setShops(shopsData);

        const accessible = hasFullAccess
          ? shopsData
          : shopsData.filter((shop) => userShops.some((userShop) => userShop.shopId === shop._id));
        const defaultShop = (currentShop && accessible.find((shop) => shop._id === currentShop.shopId)) || accessible[0];
        if (defaultShop) setSelectedShop((prev) => prev || defaultShop._id);
        if ((userRole === 'owner' || userRole === 'admin') && storesData.length > 0) {
          setSelectedStore((prev) => prev || storesData[0]._id);
        }
      } catch (error) {
        console.error('Error fetching stores and shops:', error);
      } finally {
        if (live) setIsLoading((prev) => ({ ...prev, stores: false, shops: false, stats: false }));
      }
    };
    fetchLocations();
    return () => { live = false; };
  }, [shopContextLoading, currentShop, userShops, hasFullAccess, userRole]);

  useEffect(() => {
    if (activeTab === 'stores' && selectedStore && canViewStoreInventory()) {
      fetchStoreInventory(selectedStore);
    } else if (activeTab === 'shops' && selectedShop && canAccessShop(selectedShop)) {
      fetchShopInventory(selectedShop);
    }
  }, [selectedStore, selectedShop, refreshTrigger, activeTab]);

  const refreshInventory = () => {
    setRefreshTrigger(prev => prev + 1);
  };
  
  const handleStoreChange = (e) => {
    setSelectedStore(e.target.value);
  };

  const handleShopChange = (e) => {
    setSelectedShop(e.target.value);
  };

  // Display functions
  const formatQuantityDisplay = (item) => {
    if (!item.batchBreakdown || item.batchBreakdown.length === 0) {
      return <span className="quantity-display">0 pieces</span>;
    }

    let totalPacks = 0;
    let totalPieces = 0;
    const packSize = item.batchBreakdown[0].packSize || 1;

    item.batchBreakdown.forEach(batch => {
      totalPacks += batch.packs || 0;
      totalPieces += batch.pieces || 0;
    });

    const additionalPacks = Math.floor(totalPieces / packSize);
    totalPacks += additionalPacks;
    totalPieces = totalPieces % packSize;

    return (
      <div className="quantity-display">
        {totalPacks > 0 && (
          <span className="packs">
            {totalPacks} pack{totalPacks !== 1 ? 's' : ''}
          </span>
        )}
        {totalPacks > 0 && totalPieces > 0 && <span className="separator">+</span>}
        {totalPieces > 0 && (
          <span className="pieces">
            {totalPieces} piece{totalPieces !== 1 ? 's' : ''}
          </span>
        )}
        {totalPacks === 0 && totalPieces === 0 && (
          <span className="zero">0 pieces</span>
        )}
      </div>
    );
  };

  const formatBatchBreakdown = (batchBreakdown) => {
    if (!batchBreakdown || batchBreakdown.length === 0) {
      return <div className="no-batches">No batch information</div>;
    }

    return (
      <div className="batch-breakdown">
        {batchBreakdown.map((batch, index) => (
          <div key={index} className="batch-item">
            <div className="batch-header">
              <span className="batch-number">{batch.batchNumber || `Batch ${index + 1}`}</span>
              <span className="batch-quantity">
                {batch.packs > 0 && `${batch.packs} pack${batch.packs !== 1 ? 's' : ''}`}
                {batch.packs > 0 && batch.pieces > 0 && ' + '}
                {batch.pieces > 0 && `${batch.pieces} piece${batch.pieces !== 1 ? 's' : ''}`}
                {batch.packs === 0 && batch.pieces === 0 && '0 pieces'}
              </span>
            </div>
            {batch.packSize > 1 && (
              <div className="batch-details">
                {batch.packs > 0 && (
                  <span>{batch.packs} × {batch.packSize} = {batch.packs * batch.packSize} pieces</span>
                )}
                {batch.packs > 0 && batch.pieces > 0 && ' + '}
                {batch.pieces > 0 && (
                  <span>{batch.pieces} pieces</span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    );
  };

  const formatDate = (dateString) => {
    if (!dateString) return 'N/A';
    try {
      const date = new Date(dateString);
      return isNaN(date.getTime()) 
        ? 'Invalid Date' 
        : date.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
          });
    } catch {
      return 'Invalid Date';
    }
  };

  // Show loading while shop context is loading
  if (shopContextLoading || isLoading.stores || isLoading.shops) {
    return <div className="loading">Loading data...</div>;
  }

  const accessibleShops = getAccessibleShops();
  const canViewStores = canViewStoreInventory();

  return (
    <div className="dashboard-page">
      {activeTab !== 'overview' && <h1 className="page-title">Inventory</h1>}
      
      {/* Display current shop context */}
      {currentShop && (
        <div className="shop-context-banner">
          {userShops.length > 1 && ` (${userShops.length} shops assigned)`}
        </div>
      )}
      
      {!hasFullAccess && accessibleShops.length === 0 && (
        <div className="access-warning">
          <p>You are not assigned to any shops. Please contact an administrator.</p>
        </div>
      )}

      <div className="inventory-tabs">
        <button 
          className={`tab-button ${activeTab === 'overview' ? 'active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          Overview
        </button>
        
        {/* Only show stores tab for OWNERS/ADMINS only (not staff) */}
        {canViewStores && (
          <button 
            className={`tab-button ${activeTab === 'stores' ? 'active' : ''}`}
            onClick={() => setActiveTab('stores')}
          >
            <FaWarehouse /> Store Inventory
          </button>
        )}
        
        {/* Only show shops tab if user has shop access */}
        {accessibleShops.length > 0 && (
          <button 
            className={`tab-button ${activeTab === 'shops' ? 'active' : ''}`}
            onClick={() => setActiveTab('shops')}
          >
            <FaShopify /> Shop Inventory
          </button>
        )}
      </div>

      {activeTab === 'overview' && <DashboardHome />}

      {activeTab === 'stores' && canViewStores && (
        <div className="inventory-section">
          <div className="location-selector">
            <label htmlFor="store-select">Select Store:</label>
            <select
              id="store-select"
              value={selectedStore}
              onChange={handleStoreChange}
              disabled={isLoading.inventory || isLoading.stores}
            >
              {isLoading.stores ? (
                <option value="">Loading stores...</option>
              ) : stores.length === 0 ? (
                <option value="">No stores available</option>
              ) : (
                <>
                  <option value="">Select a store</option>
                  {stores.map(store => (
                    <option key={store._id} value={store._id}>
                      {store.name} ({store.location || 'No location'})
                    </option>
                  ))}
                </>
              )}
            </select>
            <button onClick={refreshInventory} className="refresh-button">
              Refresh
            </button>
          </div>

          {isLoading.inventory ? (
            <div className="loading">Loading inventory...</div>
          ) : (
            <div className="inventory-table-container">
              <table className="inventory-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Total Quantity</th>
                    <th>Batch Breakdown</th>
                    <th>Last Updated</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {storeInventory.length > 0 ? (
                    storeInventory.map(item => (
                      <tr key={item._id}>
                        <td>
                          <div className="product-info">
                            <strong>{item.product?.name || 'Unknown Product'}</strong>
                            <small>{item.product?.sku || 'N/A'}</small>
                          </div>
                        </td>
                        <td>
                          {formatQuantityDisplay(item)}
                        </td>
                        <td>
                          {formatBatchBreakdown(item.batchBreakdown)}
                        </td>
                        <td>
                          {formatDate(item.lastUpdated)}
                        </td>
                        <td>
                          <Link 
                            to={`/owner/dashboard/inventory/store-history/${selectedStore}`}
                            className="action-link"
                          >
                            <FaHistory /> History
                          </Link>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="5" className="no-data">
                        {selectedStore ? 'No inventory data available for this store' : 'Please select a store'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {activeTab === 'shops' && accessibleShops.length > 0 && (
        <div className="inventory-section">
          <div className="location-selector">
            <label htmlFor="shop-select">Select Shop:</label>
            <select
              id="shop-select"
              value={selectedShop}
              onChange={handleShopChange}
              disabled={isLoading.inventory || isLoading.shops}
            >
              {isLoading.shops ? (
                <option value="">Loading shops...</option>
              ) : accessibleShops.length === 0 ? (
                <option value="">No shops available</option>
              ) : (
                <>
                  <option value="">Select a shop</option>
                  {accessibleShops.map(shop => (
                    <option key={shop._id} value={shop._id}>
                      {shop.name} ({shop.location || 'No location'})
                    </option>
                  ))}
                </>
              )}
            </select>
            <button onClick={refreshInventory} className="refresh-button">
              Refresh
            </button>
          </div>

          {isLoading.inventory ? (
            <div className="loading">Loading inventory...</div>
          ) : (
            <div className="inventory-table-container">
              <table className="inventory-table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Total Quantity</th>
                    <th>Batch Breakdown</th>
                    <th>Last Updated</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {shopInventory.length > 0 ? (
                    shopInventory.map(item => (
                      <tr key={item._id}>
                        <td>
                          <div className="product-info">
                            <strong>{item.product?.name || 'Unknown Product'}</strong>
                            <small>{item.product?.sku || 'N/A'}</small>
                          </div>
                        </td>
                        <td>
                          {formatQuantityDisplay(item)}
                        </td>
                        <td>
                          {formatBatchBreakdown(item.batchBreakdown)}
                        </td>
                        <td>
                          {formatDate(item.lastUpdated)}
                        </td>
                        <td>
                          <div className="action-buttons">
                            <Link 
                              to={`/owner/dashboard/inventory/shop-history/${selectedShop}`}
                              className="action-link"
                            >
                              <FaHistory /> History
                            </Link>
                            {canAccessShop(selectedShop) && (
                              <Link 
                                to="/owner/dashboard/sales"
                                className="action-link"
                              >
                                <FaShoppingCart /> Sale
                              </Link>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="5" className="no-data">
                        {selectedShop ? 'No inventory data available for this shop' : 'Please select a shop'}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default InventoryOverview;